import { positionAt, type Timeline } from '@watch/shared';
export const serverNow=()=>performance.timeOrigin+performance.now();
export const LEAD_MS=1600;
export type TimelineAction={action:'load';file:string}|{action:'pause'|'resume'|'stop'}|{action:'seek';position:number};
export function transition(roomId:string,previous:Timeline|null,action:TimelineAction,now:number,lead=LEAD_MS):Timeline {
 const effectiveAt=now+lead;
 if(previous&&previous.effectiveAt>now)throw Error('Playback change already scheduled');
 if(action.action==='load')return {roomId,version:(previous?.version??0)+1,media:action.file,state:'playing',position:0,effectiveAt};
 if(!previous)throw Error('Select media first');
 const position=positionAt(previous,effectiveAt);
 return {...previous,version:previous.version+1,effectiveAt,state:action.action==='stop'?'stopped':action.action==='pause'?'paused':action.action==='resume'?'playing':previous.state==='stopped'?'paused':previous.state,position:action.action==='stop'?0:action.action==='seek'?action.position:position};
}
