import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { isAbsolute, join } from 'node:path';
import type { VLCController } from './controller.js';

export function findVlc(env: NodeJS.ProcessEnv): string | undefined {
  const candidates = env.VLC_BINARY ? [env.VLC_BINARY] : [
    ...[env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter((p): p is string => Boolean(p)).map(p => join(p,'VideoLAN','VLC','vlc.exe')),
    '/usr/bin/vlc', '/Applications/VLC.app/Contents/MacOS/VLC'];
  return candidates.find(p => isAbsolute(p) && existsSync(p));
}
export function portFree(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const s = connect({host:'127.0.0.1',port});
    const finish = (free:boolean) => { s.destroy(); resolve(free); };
    s.once('connect',()=>finish(false));
    s.once('error',(e:NodeJS.ErrnoException)=>finish(e.code==='ECONNREFUSED'));
    s.setTimeout(1000,()=>finish(false));
  });
}
export function launchVlc(binary:string,port:number,password:string): ChildProcess {
  // No shell; avoid forwarding backend or operator credentials to the child.
  const env={...process.env}; for(const key of ['AGENT_TOKEN','OPERATOR_TOKEN','VLC_PASSWORD']) delete env[key];
  return spawn(binary,['--no-one-instance','--extraintf','http','--http-host','127.0.0.1','--http-port',String(port),'--http-password',password],{shell:false,stdio:'ignore',env});
}
type ManagedChild = Pick<ChildProcess,'once'|'kill'>;
type Options = {binary:string;port:number;password:string;probe:()=>Promise<unknown>;free?: (port:number)=>Promise<boolean>;launch?: (binary:string,port:number,password:string)=>ManagedChild;log?:(message:string)=>void;intervalMs?:number;now?:()=>number;random?:()=>number};
export class VlcSupervisor {
  private child?:ManagedChild;
  private closed=false; private running=false; private timer?:ReturnType<typeof setTimeout>;
  private nextAttempt=0; private failures=0; private startedAt=0; private label='';
  constructor(private readonly o:Options) {}
  private note(label:string){if(this.label!==label){this.label=label;this.o.log?.(label);}}
  private backoff(){this.failures++;this.nextAttempt=(this.o.now??Date.now)()+Math.min(30000,1000*2**Math.min(this.failures-1,5)*(0.75+(this.o.random??Math.random)()*0.5));}
  async tick(){
    if(this.closed||this.running)return;this.running=true;
    try{
      try {await this.o.probe(); if(this.closed)return;this.failures=0;this.note('VLC API available');return;} catch { /* API not reachable */ }
      if(this.closed)return;
      const now=(this.o.now??Date.now)();
      // Do not terminate a live player on transient API errors. A failed initial startup is reported, not killed/restarted in a loop.
      if(this.child){this.note(now-this.startedAt>15000?'Managed VLC is running but API unavailable; close VLC to retry':'Waiting for managed VLC API');return;}
      if(now<this.nextAttempt)return;
      if(!await (this.o.free??portFree)(this.o.port)){this.note('VLC port occupied; check local player configuration');this.backoff();return;}
      if(this.closed)return;
      try{
        const child=(this.o.launch??launchVlc)(this.o.binary,this.o.port,this.o.password);this.child=child;this.startedAt=now;
        const ended=()=>{if(this.child!==child)return;this.child=undefined;if(!this.closed){this.backoff();this.note('Managed VLC exited; recovery scheduled');}};
        child.once('exit',ended);child.once('error',ended);this.note('Starting managed VLC');
      }catch{this.backoff();this.note('VLC launch failed; recovery scheduled');}
    }finally{this.running=false;}
  }
  start(){if(this.closed||this.timer)return;const loop=async()=>{try{await this.tick();}catch{this.note('VLC monitor failed; retrying');}finally{if(!this.closed)this.timer=setTimeout(loop,this.o.intervalMs??2000);}};this.timer=setTimeout(loop,0);}
  close(){if(this.closed)return;this.closed=true;if(this.timer)clearTimeout(this.timer);const child=this.child;this.child=undefined;if(child){try{child.kill();}catch{/* owned process may already have exited */}}}
}
export function createSupervisor(vlc:VLCController,env:NodeJS.ProcessEnv,password:string){
  const mode=env.VLC_AUTO_LAUNCH??'0';if(!['0','1'].includes(mode))throw Error('Invalid VLC_AUTO_LAUNCH');if(mode==='0')return;
  const binary=findVlc(env);if(!binary)throw Error('VLC executable not found; set VLC_BINARY to its absolute path');
  return new VlcSupervisor({binary,port:Number(env.VLC_PORT??8081),password,probe:()=>vlc.getStatus(),log:console.log});
}
