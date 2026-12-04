import { correction, positionAt, type AgentStatus, type SyncMetric, type Timeline } from '@watch/shared';
import type { VLCController } from '../vlc/controller.js';
export class ClockEstimate {
 private samples:{rtt:number;offset:number;at:number}[]=[];
 add(sent:number,received:number,server:number){const rtt=received-sent;if(rtt<0||rtt>1000)return false;this.samples=this.samples.filter(s=>received-s.at<10000);this.samples.push({rtt,offset:server-(sent+received)/2,at:received});if(this.samples.length>12)this.samples.shift();return true;}
 now(local=performance.now()){const best=this.samples.slice().sort((a,b)=>a.rtt-b.rtt).slice(0,3);if(!best.length)throw Error('Clock not sampled');const offsets=best.map(s=>s.offset).sort((a,b)=>a-b);return local+offsets[Math.floor(offsets.length/2)]!;}
 reset(){this.samples=[];}
}
type Player=Pick<VLCController,'getSyncStatus'|'getStatus'|'play'|'pause'|'resume'|'seek'|'stop'|'setRate'>;
export class SyncEngine {
 private applied=''; private requested=''; private media=''; private duration=0; private owned=false; private lastUrl:string|undefined; private progress?:{position:number;at:number}; private lastSeek=-Infinity; private retryAt=0; private failures=0;
 constructor(private player:Player,private now:()=>number,private localNow:()=>number=()=>performance.now()){}
 reset(){this.applied='';this.requested='';this.progress=undefined;this.lastSeek=-Infinity;this.retryAt=0;this.failures=0;}
 async clear(active:()=>boolean){if(this.owned&&this.lastUrl&&active()){try{const sample=await this.player.getSyncStatus(this.lastUrl);if(sample.matches&&active())await this.player.stop();}catch{/* no longer reachable */}}this.owned=false;this.lastUrl=undefined;this.media='';this.duration=0;this.reset();}
 async reconcile(t:Timeline,url:string,rttMs:number,active:()=>boolean):Promise<{metric:SyncMetric;status:AgentStatus|null}>{
  const key=`${t.roomId}:${t.version}`;const media=`${t.roomId}:${t.media}`;const changed=key!==this.applied;if(key!==this.requested){this.requested=key;this.progress=undefined;this.retryAt=0;this.failures=0;}
  if(media!==this.media){this.media=media;this.duration=0;this.retryAt=0;this.failures=0;}
  const metric=(mode:SyncMetric['mode'],driftMs:number|null=null):SyncMetric=>({roomId:t.roomId,version:t.version,rttMs,driftMs,mode});
  const check=()=>{if(!active())throw Error('Session ended');};
  let status:AgentStatus|null=null;
  try{
    check();if(this.now()<t.effectiveAt)return {metric:metric('waiting'),status:await this.player.getStatus()};
    if(this.localNow()<this.retryAt)return {metric:metric('loading'),status:await this.player.getStatus()};
    const sample=await this.player.getSyncStatus(url);status=sample.status;check();
    if(t.state==='stopped'){if(sample.matches){status=await this.player.stop();check();}this.owned=false;this.applied=key;return {metric:metric('tracking',0),status};}
    const expected=positionAt(t,this.now());
    if(!changed&&sample.matches&&status.state==='playing'&&t.state==='playing'){
      const local=this.localNow();if(!this.progress||Math.abs(status.position-this.progress.position)>=0.12)this.progress={position:status.position,at:local};
      const stalled=local-this.progress.at;
      // VLC can still say playing while data is stalled. Give it time to recover before hard correction.
      if(stalled>=3000&&stalled<8000)return {metric:metric('buffering',Math.max(-864000000,Math.min(864000000,(expected-status.position)*1000))),status};
    }else this.progress=undefined;
    if(sample.matches&&status.duration>0)this.duration=status.duration;
    if(this.duration>0&&expected>=this.duration){if(sample.matches&&status.state!=='stopped')status=await this.player.stop();this.owned=false;this.applied=key;return {metric:metric('ended'),status};}
    let force=changed;
    if(!sample.matches||status.state==='stopped'){
      this.owned=true;this.lastUrl=url;status=await this.player.play(url);check();
      // Pause while catching up; a slow individual player cannot stall the room.
      status=await this.player.pause();check();this.duration=status.duration;force=true;
    }else if(status.state==='unknown'){return {metric:metric('loading'),status};}
    if(status.duration<=0)return {metric:metric('loading'),status};
    this.owned=true;this.lastUrl=url;
    if(t.state==='paused'&&status.state==='playing'){status=await this.player.pause();check();}
    const target=positionAt(t,this.now());
    if(status.duration>0&&target>=status.duration){status=await this.player.stop();this.owned=false;this.applied=key;return {metric:metric('ended'),status};}
    // For unchanged media use the measured sample time rather than assuming a network read is instantaneous.
    const drift=target-(status.position+(status.state==='playing'&&!force&&t.state==='playing'?Math.max(0,this.localNow()-sample.sampledAt)/1000*status.rate:0));
    const decision=correction(drift,status.rate,t.state==='playing',force);
    let mode:SyncMetric['mode']='tracking';
    if(decision.kind==='seek'&&(force||this.localNow()-this.lastSeek>=4000)){
      if(Math.abs(status.rate-1)>0.005){status=await this.player.setRate(1);check();}
      const seek=Math.max(0,Math.min(Math.round(positionAt(t,this.now())),Math.ceil(status.duration)-1));
      if(status.duration>0){status=await this.player.seek(seek);check();this.lastSeek=this.localNow();this.progress=undefined;mode='correcting';}
    }else if(decision.kind==='rate'){status=await this.player.setRate(decision.rate!);check();mode='correcting';}
    if(t.state==='playing'&&status.state==='paused'){status=await this.player.resume();check();}
    this.applied=key;this.failures=0;this.retryAt=0;
    return {metric:metric(mode,Math.max(-864000000,Math.min(864000000,drift*1000))),status};
  }catch{this.failures++;this.retryAt=this.localNow()+Math.min(15000,1000*2**Math.min(4,this.failures-1));return {metric:metric(status?'loading':'offline'),status:null};}
 }
}
