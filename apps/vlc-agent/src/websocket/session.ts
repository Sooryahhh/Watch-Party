import { io } from 'socket.io-client';
import { commandSchema, deviceSchema, tokenSchema, syncSnapshotSchema, type CommandResult } from '@watch/shared';
import { ClockEstimate, SyncEngine } from '../synchronization/engine.js';
import { setTimeout as delay } from 'node:timers/promises';
import type { VLCController } from '../vlc/controller.js';
export function startSession(vlc:VLCController,env:NodeJS.ProcessEnv) {
 const url=new URL(env.SERVER_URL??'http://127.0.0.1:4000');
 if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||(url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='127.0.0.1'))) throw Error('Unsafe backend URL');
 const token=tokenSchema.parse(env.AGENT_TOKEN);const deviceId=deviceSchema.parse(env.AGENT_DEVICE_ID??'local-vlc');
 const roomMode=env.AGENT_MODE==='room';
 const socket=io(`${url.origin}/${env.AGENT_MODE === 'room' ? 'room-agent' : 'agent'}`,{auth:{token,deviceId,...(roomMode?{syncVersion:1}:{})},transports:['websocket'],reconnection:true,reconnectionDelay:1000,reconnectionDelayMax:30000,randomizationFactor:0.5,timeout:5000,autoConnect:false});
 let registered=false, busy=false, polling=false, closed=false, generation=0, lastSequence=0;
 const ids=new Set<string>();
 const clock=new ClockEstimate();const sync=new SyncEngine(vlc,()=>clock.now());
 socket.on('connect',()=>{registered=false;generation++;lastSequence=0;ids.clear();clock.reset();sync.reset();});
 socket.on('agent:registered',(data:unknown)=>{if(data&&typeof data==='object'&&'deviceId' in data&&data.deviceId===deviceId){registered=true;console.log('Backend agent registered');}});
 socket.on('disconnect',()=>{registered=false;generation++;console.log('Backend disconnected');});
 socket.on('connect_error',()=>console.log('Backend connection failed; check credentials and server'));
 socket.on('agent:command',async(raw:unknown,ack:unknown)=>{
  if(typeof ack!=='function')return;
  const reply=(r:CommandResult)=>{if(socket.connected&&registered&&epoch===generation)ack(r);};const epoch=generation;
  if(!registered||closed){reply({ok:false,error:'offline'});return;}
  const parsed=commandSchema.safeParse(raw);if(!parsed.success){reply({ok:false,error:'invalid'});return;}
  const c=parsed.data;if(c.expiresAt<=Date.now()||c.expiresAt>Date.now()+30000||c.sequence<=lastSequence||ids.has(c.id)){reply({ok:false,error:'stale'});return;}
  if(busy||polling){reply({ok:false,error:'busy'});return;}
  lastSequence=c.sequence;ids.add(c.id);if(ids.size>512)ids.delete(ids.values().next().value!);busy=true;
  try{const op=c.operation;const status=await (op.action==='play'?vlc.play(op.url):op.action==='seek'?vlc.seek(op.position):op.action==='pause'?vlc.pause():op.action==='resume'?vlc.resume():vlc.stop());reply({ok:true,status});}catch{reply({ok:false,error:'failed'});}finally{busy=false;}
 });
 const timer=setInterval(async()=>{if(closed||!registered||busy||polling)return;polling=true;const epoch=generation;const active=()=>!closed&&registered&&epoch===generation;try{
  if(roomMode){const sent=performance.now();const raw:unknown=await socket.timeout(1200).emitWithAck('sync:pull');const received=performance.now();const p=syncSnapshotSchema.safeParse(raw);if(!active()||!p.success)return;
   if(!clock.add(sent,received,p.data.serverNow))return;
   if(p.data.timeline&&p.data.url){let t=p.data.timeline;let mediaUrl=p.data.url;let rtt=received-sent;const wait=t.effectiveAt-clock.now();
    if(wait>0&&wait<=2000){await delay(wait+5);if(!active())return;
      // Recheck authorization and revision after a scheduled wait (room may have been left).
      const a=performance.now();const next=syncSnapshotSchema.safeParse(await socket.timeout(1200).emitWithAck('sync:pull'));const b=performance.now();if(!active()||!next.success||!clock.add(a,b,next.data.serverNow))return;
      if(!next.data.timeline||!next.data.url){await sync.clear(active);return;}
      t=next.data.timeline;mediaUrl=next.data.url;rtt=b-a;
    }
    if(!active())return;const r=await sync.reconcile(t,mediaUrl,rtt,active);if(active())socket.volatile.emit('sync:report',r);return;}

   await sync.clear(active);
  }
  const status=await vlc.getStatus();if(active())socket.volatile.emit('agent:report',{status});
 }catch{if(active())socket.volatile.emit('agent:report',{status:null});}finally{polling=false;}},roomMode?750:2000);
 socket.connect();
 return ()=>{closed=true;registered=false;generation++;clearInterval(timer);socket.removeAllListeners();socket.disconnect();};
}
