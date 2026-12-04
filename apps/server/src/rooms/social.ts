import {randomUUID} from 'node:crypto';
import type {Server,Socket} from 'socket.io';
import {z} from 'zod';
import type {Snapshot} from '../database/store.js';
export type Identity={key:string;user:{id:string;name:string}};
type Message={id:string;user:string;name:string;text:string;at:number;kind:'chat'|'system'};
const emojis=['❤️','😂','😱','👏','🔥','🍿'] as const;
const signal=z.object({to:z.string().max(128),description:z.object({type:z.enum(['offer','answer']),sdp:z.string().max(32000)}).strict().optional(),candidate:z.object({candidate:z.string().max(4096),sdpMid:z.string().max(128).nullable().optional(),sdpMLineIndex:z.number().int().min(0).max(100).nullable().optional(),usernameFragment:z.string().max(256).nullable().optional()}).strict().optional()}).strict().refine(p=>Boolean(p.description)!==Boolean(p.candidate));
export function installSocial(io:Server,origins:Set<string>,identity:(cookie:string|undefined)=>Identity|undefined,isMember:(room:string,user:string)=>boolean,initial:Snapshot['messages']=[],commit:()=>Promise<void>=()=>Promise.resolve()){
 const ns=io.of('/social');const histories=new Map<string,Message[]>();
 const chats=new Map<string,Snapshot['messages']>();
 for(const {room,...message} of initial){const h=histories.get(room)??[];h.push(message);histories.set(room,h.slice(-100));const c=chats.get(room)??[];c.push({room,...message});chats.set(room,c.slice(-100));}
 const clients=new Map<string,{socket:Socket;room:string;identity:Identity;voice:boolean;muted:boolean;window:number;count:number}>();
 const valid=(c:NonNullable<ReturnType<typeof clients.get>>)=>identity(c.socket.handshake.headers.cookie)?.key===c.identity.key&&isMember(c.room,c.identity.user.id);
 const list=(room:string)=>[...clients.values()].filter(c=>c.room===room&&valid(c));
 const send=(room:string,event:string,data:unknown)=>{for(const c of list(room))c.socket.emit(event,data);};
 function snapshot(room:string){send(room,'social:presence',{online:[...new Set(list(room).map(c=>c.identity.user.id))],voice:list(room).filter(c=>c.voice).map(c=>({id:c.socket.id,user:c.identity.user.id,name:c.identity.user.name,muted:c.muted}))});}
 function add(room:string,m:Message){const h=histories.get(room)??[];h.push(m);if(h.length>100)h.shift();histories.set(room,h);if(m.kind==='chat'){const c=chats.get(room)??[];c.push({room,...m,kind:'chat'});chats.set(room,c.slice(-100));void commit().then(()=>send(room,'social:message',m)).catch(()=>send(room,'social:error','Message storage unavailable.'));}else send(room,'social:message',m);}
 function system(room:string,i:Identity,text:string){add(room,{id:randomUUID(),user:i.user.id,name:i.user.name,text,at:Date.now(),kind:'system'});}
 ns.use((s,next)=>{const i=identity(s.handshake.headers.cookie),room=s.handshake.auth?.roomId;if(!origins.has(s.handshake.headers.origin??'')||!i||typeof room!=='string'||!isMember(room,i.user.id)){next(Error('Room access denied'));return;}if(list(room).length>=40){next(Error('Room connection limit'));return;}next();});
 ns.on('connection',s=>{const i=identity(s.handshake.headers.cookie),room=s.handshake.auth.roomId as string;if(!i||!isMember(room,i.user.id)||list(room).length>=40){s.disconnect();return;}const first=!list(room).some(c=>c.identity.user.id===i.user.id);const c={socket:s,room,identity:i,voice:false,muted:false,window:Date.now(),count:0};clients.set(s.id,c);
 s.emit('social:history',histories.get(room)??[]);if(first)system(room,i,'joined the room');snapshot(room);
 function event(name:string,fn:(raw:unknown)=>void){s.on(name,(raw:unknown)=>{if(!valid(c)){s.disconnect();return;}const now=Date.now();if(now-c.window>=10000){c.window=now;c.count=0;}if(++c.count>180&&name!=='voice:leave'){s.emit('social:error','Too many events.');return;}fn(raw);});}
 let lastChat=0,lastReaction=0,lastTyping=0;
 event('social:chat',raw=>{const p=z.string().trim().min(1).max(500).safeParse(raw);if(!p.success){s.emit('social:error','Message must contain 1–500 characters.');return;}if(Date.now()-lastChat<500){s.emit('social:error','Please slow down.');return;}lastChat=Date.now();add(room,{id:randomUUID(),user:i.user.id,name:i.user.name,text:p.data,at:Date.now(),kind:'chat'});});
 event('social:reaction',raw=>{const p=z.enum(emojis).safeParse(raw);if(!p.success||Date.now()-lastReaction<750)return;lastReaction=Date.now();send(room,'social:reaction',{id:randomUUID(),name:i.user.name,emoji:p.data});});
 event('social:typing',raw=>{if(typeof raw!=='boolean'||Date.now()-lastTyping<500)return;lastTyping=Date.now();send(room,'social:typing',{user:i.user.id,name:i.user.name,active:raw});});
 event('voice:join',()=>{if(c.voice)return;if(list(room).filter(x=>x.voice).length>=6||list(room).some(x=>x.voice&&x.identity.user.id===i.user.id)){s.emit('voice:error','Voice is limited to six people and one connection per account.');return;}c.voice=true;c.muted=false;snapshot(room);});
 event('voice:leave',()=>{c.voice=false;snapshot(room);});
 event('voice:mute',raw=>{if(c.voice&&typeof raw==='boolean'){c.muted=raw;snapshot(room);}});
 event('voice:signal',raw=>{const p=signal.safeParse(raw);if(!p.success||!c.voice)return;const target=clients.get(p.data.to);if(!target||target===c||target.room!==room||!target.voice||!valid(target))return;const {to,...payload}=p.data;target.socket.emit('voice:signal',{from:s.id,...payload});});
 s.on('disconnect',()=>{clients.delete(s.id);if(!list(room).some(x=>x.identity.user.id===i.user.id)&&(list(room).length>0||isMember(room,i.user.id)))system(room,i,'left the room');snapshot(room);});
 });
 function prune(){for(const c of clients.values())if(!valid(c))c.socket.disconnect();}
 const timer=setInterval(prune,5000);timer.unref();io.httpServer.once('close',()=>clearInterval(timer));
 return {prune,persistedMessages:()=>[...chats.values()].flat(),removeRoom(room:string){chats.delete(room);histories.delete(room);for(const c of clients.values())if(c.room===room)c.socket.disconnect();histories.delete(room);}};
}
