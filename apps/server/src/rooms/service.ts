import type { Express, RequestHandler, Request } from 'express';
import type { Server, Socket } from 'socket.io';
import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { actionSchema, reportSchema, resultSchema, syncReportSchema, type AgentStatus, type Timeline, type SyncMetric } from '@watch/shared';
import { writer,validateSnapshot,type Snapshot,type Store } from '../database/store.js';
import { installSocial } from './social.js';
import { createDiscovery, movieMappings } from '../media/discovery.js';
import { mediaProvider } from '../media/provider.js';
import { transition, serverNow } from '../synchronization/timeline.js';
const derive=promisify(scrypt);
const secret=()=>randomBytes(32).toString('hex');
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
type User={id:string;name:string;salt:string;password:Buffer};
type Room={id:string;code:string;name:string;host:string;members:Set<string>;media:string|null;busy:boolean;timeline:Timeline|null};
type Device={id:string;owner:string;tokenHash:string;socket?:Socket;status:AgentStatus|null;lastReport:number|null;sequence:number;sync?:boolean;metric?:SyncMetric;metricAt?:number};
const credentials=z.object({name:z.string().trim().regex(/^[A-Za-z0-9_-]{3,32}$/),password:z.string().min(12).max(128)}).strict();
const roomName=z.object({name:z.string().trim().min(1).max(80)}).strict();
const filename=/^[A-Za-z0-9_-]+\.(mp4|mkv)$/;
export function installRooms(app:Express,io:Server,env:NodeJS.ProcessEnv,origins:Set<string>,persistence?:{initial:Snapshot;store:Store;onFailure:()=>void}){
 const users=new Map<string,User>(), names=new Map<string,User>(), sessions=new Map<string,{uid:string;expires:number}>(), rooms=new Map<string,Room>(), codes=new Map<string,Room>(), devices=new Map<string,Device>();
 const hostedCatalog=[...new Set((env.ROOM_MEDIA_FILES??'').split(',').map(s=>s.trim()).filter(Boolean))];
 if(hostedCatalog.some(n=>!filename.test(n)))throw Error('Invalid ROOM_MEDIA_FILES');
 const media=mediaProvider(env,hostedCatalog);
 const catalog=media.files;
 const discovery=createDiscovery(env.TMDB_READ_TOKEN,movieMappings(env.TMDB_MEDIA_MAP,catalog));
 if(catalog.length>1000)throw Error('Media catalogue exceeds storage limit');
 const signed=(file:string)=>media.sign(file);
 app.get('/api/party/config',(_req,res)=>res.set('Cache-Control','no-store').json({mediaOrigin:media.origin,persistent:Boolean(persistence)}));
 if(persistence){const initial=validateSnapshot(persistence.initial);for(const u of initial.users){const user={...u,password:Buffer.from(u.password,'hex')};users.set(user.id,user);names.set(user.name.toLowerCase(),user);}for(const v of initial.sessions)if(v.expires>Date.now())sessions.set(v.key,{uid:v.uid,expires:v.expires});for(const r of initial.rooms){const room:Room={...r,media:r.media&&catalog.includes(r.media)?r.media:null,members:new Set(),busy:false,timeline:null};rooms.set(r.id,room);codes.set(r.code,room);}for(const m of initial.members)rooms.get(m.room)!.members.add(m.uid);for(const d of initial.devices)devices.set(d.id,{...d,status:null,lastReport:null,sequence:0});}
 const capture=():Snapshot=>({users:[...users.values()].map(u=>({...u,password:u.password.toString('hex')})),sessions:[...sessions].filter(([,v])=>v.expires>Date.now()).map(([key,v])=>({key,...v})),rooms:[...rooms.values()].map(({id,code,name,host,media})=>({id,code,name,host,media})),members:[...rooms.values()].flatMap(r=>[...r.members].map(uid=>({room:r.id,uid}))),devices:[...devices.values()].map(({id,owner,tokenHash})=>({id,owner,tokenHash})),messages:social.persistedMessages(),catalog:catalog.map(name=>({name}))});
 const storage=writer(persistence?.store,capture,persistence?.onFailure??(()=>{}));
 const commit=storage.commit;
 const cookie='wp_session';
 const secure=env.COOKIE_SECURE==='true';
 const options={httpOnly:true,sameSite:'strict' as const,secure,path:'/',maxAge:12*3600*1000};
 function identity(header:string|undefined){const value=header?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1);if(!storage.healthy()||!value||!/^[a-f0-9]{64}$/.test(value))return;const key=hash(value);const s=sessions.get(key);if(!s)return;if(s.expires<=Date.now()){sessions.delete(key);return;}return {key,user:users.get(s.uid)!};}
 function session(req:Request){return identity(req.headers.cookie);}
 const social=installSocial(io,origins,identity,(room,user)=>rooms.get(room)?.members.has(user)===true,persistence?.initial.messages,commit);
 const guard:RequestHandler=(req,res,next)=>{if(!session(req)){res.status(401).json({error:'Sign in required'});return;}next();};
 app.use('/api/party',(req,res,next)=>{if(!storage.healthy()){res.sendStatus(503);return;}res.set('Cache-Control','no-store');if(!['GET','HEAD'].includes(req.method)&&(!req.headers.origin||!origins.has(req.headers.origin)||!req.is('application/json'))){res.status(403).json({error:'Untrusted request'});return;}next();});
 const attempts=new Map<string,{count:number;until:number}>();
 const throttle:RequestHandler=(req,res,next)=>{const now=Date.now();for(const [k,v] of attempts)if(v.until<=now)attempts.delete(k);const key=req.ip??'local';let a=attempts.get(key);if(!a){if(attempts.size>=1000){res.sendStatus(429);return;}a={count:0,until:now+60000};attempts.set(key,a);}if(++a.count>20){res.status(429).json({error:'Try again later'});return;}next();};
 async function login(res:Parameters<RequestHandler>[1],u:User,req:Request){const old=session(req);if(old){sessions.delete(old.key);social.prune();}for(const [k,v] of sessions)if(v.expires<=Date.now())sessions.delete(k);if(sessions.size>=1000){res.sendStatus(503);return;}const token=secret();sessions.set(hash(token),{uid:u.id,expires:Date.now()+options.maxAge});await commit();res.cookie(cookie,token,options).json({id:u.id,name:u.name});}
 app.post('/api/party/register',throttle,async(req,res)=>{const p=credentials.safeParse(req.body);if(!p.success){res.status(400).json({error:'Use a 3–32 character username and 12–128 character password'});return;}const key=p.data.name.toLowerCase();if(names.has(key)||users.size>=200){res.status(409).json({error:'Account unavailable'});return;}const salt=secret();const password=await derive(p.data.password,salt,64) as Buffer;if(names.has(key)||users.size>=200){res.sendStatus(409);return;}const u={id:randomUUID(),name:p.data.name,salt,password};users.set(u.id,u);names.set(key,u);await login(res,u,req);});
 app.post('/api/party/login',throttle,async(req,res)=>{const p=credentials.safeParse(req.body);if(!p.success){res.sendStatus(400);return;}const u=names.get(p.data.name.toLowerCase());const candidate=await derive(p.data.password,u?.salt??'0'.repeat(64),64) as Buffer;if(!u||!timingSafeEqual(candidate,u.password)){res.status(401).json({error:'Invalid credentials'});return;}await login(res,u,req);});
 app.post('/api/party/logout',async(req,res)=>{const s=session(req);if(s)sessions.delete(s.key);social.prune();await commit();res.clearCookie(cookie,{httpOnly:true,sameSite:'strict',secure,path:'/'}).json({ok:true});});
 app.get('/api/party/me',guard,(req,res)=>{const u=session(req)!.user;res.json({id:u.id,name:u.name});});
 function view(r:Room){return {id:r.id,name:r.name,code:r.code,host:r.host,media:r.media,busy:r.busy,timeline:r.timeline,serverNow:serverNow(),members:[...r.members].map(id=>({id,name:users.get(id)!.name,devices:[...devices.values()].filter(d=>d.owner===id).map(d=>({id:d.id,connected:!!d.socket,status:d.lastReport&&Date.now()-d.lastReport<10000?d.status:null,lastReport:d.lastReport,sync:d.sync===true,metric:d.metricAt&&Date.now()-d.metricAt<5000&&d.metric?.roomId===r.id&&d.metric?.version===r.timeline?.version?d.metric:null}))}))};}
 app.get('/api/party/rooms',guard,(req,res)=>{const uid=session(req)!.user.id;res.json([...rooms.values()].filter(r=>r.members.has(uid)).map(view));});
 app.post('/api/party/rooms',guard,async(req,res)=>{const p=roomName.safeParse(req.body);const uid=session(req)!.user.id;if(!p.success){res.sendStatus(400);return;}if(rooms.size>=200||[...rooms.values()].some(r=>r.members.has(uid))){res.status(409).json({error:'Leave your current room first'});return;}const r:Room={id:randomUUID(),code:secret(),name:p.data.name,host:uid,members:new Set([uid]),media:null,busy:false,timeline:null};rooms.set(r.id,r);codes.set(r.code,r);await commit();res.status(201).json(view(r));});
 app.post('/api/party/join',guard,async(req,res)=>{const uid=session(req)!.user.id;const code=z.object({code:z.string().regex(/^[a-f0-9]{64}$/)}).strict().safeParse(req.body);const r=code.success?codes.get(code.data.code):undefined;if(!r){res.sendStatus(404);return;}if(r.members.has(uid)){res.json(view(r));return;}if(r.busy||r.members.size>=20||[...rooms.values()].some(x=>x.members.has(uid))){res.sendStatus(409);return;}r.members.add(uid);await commit();res.json(view(r));});
 function member(req:Request){const r=rooms.get(String(req.params.id));return r?.members.has(session(req)!.user.id)?r:undefined;}
 app.get('/api/party/rooms/:id',guard,(req,res)=>{const r=member(req);if(!r){res.sendStatus(404);return;}res.json(view(r));});
 app.post('/api/party/rooms/:id/leave',guard,async(req,res)=>{const r=member(req);if(!r){res.sendStatus(404);return;}if(r.busy){res.sendStatus(409);return;}const uid=session(req)!.user.id;r.members.delete(uid);social.prune();if(!r.members.size){rooms.delete(r.id);codes.delete(r.code);social.removeRoom(r.id);}else if(r.host===uid)r.host=r.members.values().next().value!;await commit();res.json({ok:true});});
 app.get('/api/party/media',guard,(_req,res)=>res.json(catalog));
 app.get('/api/party/discovery',guard,async(req,res)=>{
  const {q='',language='ml',page='1'}=req.query;
  if(typeof q!=='string'||q.length>100||(language!=='ml'&&language!=='all')||typeof page!=='string'||!/^([1-9]|10)$/.test(page)){res.sendStatus(400);return;}
  res.set('Cache-Control','no-store');
  try{res.json(await discovery.search(q.trim(),language==='ml',Number(page)));}catch{res.status(503).json({error:'Movie discovery temporarily unavailable'});}
 });
 app.post('/api/party/device',guard,async(req,res)=>{const uid=session(req)!.user.id;if([...rooms.values()].some(r=>r.members.has(uid)&&r.busy)){res.sendStatus(409);return;}for(const [id,d] of devices)if(d.owner===uid){d.socket?.disconnect(true);devices.delete(id);}const token=secret(),id=randomUUID();devices.set(id,{id,owner:uid,tokenHash:hash(token),status:null,lastReport:null,sequence:0});await commit();res.json({id,token});});
 const ns=io.of('/room-agent');
 ns.use((s,next)=>{const {token,deviceId}=s.handshake.auth;const d=typeof deviceId==='string'?devices.get(deviceId):undefined;if(!storage.healthy()||s.handshake.headers.origin||!d||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)||!timingSafeEqual(Buffer.from(hash(token)),Buffer.from(d.tokenHash))){next(Error('Unauthorized agent'));return;}next();});
 ns.on('connection',s=>{const d=devices.get(s.handshake.auth.deviceId)!;if(!d||d.socket){s.disconnect(true);return;}d.socket=s;d.status=null;d.lastReport=null;d.sequence=0;d.sync=s.handshake.auth.syncVersion===1;d.metric=undefined;d.metricAt=undefined;s.on('agent:report',(data:unknown)=>{const p=reportSchema.safeParse(data);if(d.socket===s&&p.success&&!(d.sync&&[...rooms.values()].some(r=>r.timeline&&r.members.has(d.owner)))){d.status=p.data.status;d.lastReport=Date.now();}});s.on('sync:pull',(ack:unknown)=>{if(typeof ack!=='function'||d.socket!==s||!d.sync)return;const r=[...rooms.values()].find(x=>x.members.has(d.owner));const timeline=r?.timeline??null;ack({serverNow:serverNow(),timeline,url:timeline?signed(timeline.media):null});});s.on('sync:report',(raw:unknown)=>{if(d.socket!==s||!d.sync)return;const p=syncReportSchema.safeParse(raw);if(!p.success)return;const r=rooms.get(p.data.metric.roomId);if(r?.members.has(d.owner)&&r.timeline?.version===p.data.metric.version){d.metric=p.data.metric;d.metricAt=Date.now();d.status=p.data.status;d.lastReport=d.metricAt;}});s.on('disconnect',()=>{if(d.socket===s){d.socket=undefined;d.status=null;d.lastReport=null;d.metric=undefined;d.metricAt=undefined;}});s.emit('agent:registered',{deviceId:d.id});});
 app.post('/api/party/rooms/:id/command',guard,async(req,res)=>{const r=member(req);if(!r){res.sendStatus(404);return;}if(r.host!==session(req)!.user.id){res.sendStatus(403);return;}if(r.busy){res.sendStatus(409);return;}const load=z.object({action:z.literal('load'),file:z.string()}).strict().safeParse(req.body);let operation:z.infer<typeof actionSchema>;if(load.success){if(!catalog.includes(load.data.file)){res.sendStatus(400);return;}operation={action:'play',url:signed(load.data.file)};}else{const p=actionSchema.safeParse(req.body);if(!p.success||p.data.action==='play'){res.sendStatus(400);return;}operation=p.data;}
 const targets=[...devices.values()].filter(d=>r.members.has(d.owner)&&d.socket);if(!targets.length&&!r.timeline&&!load.success){res.status(409).json({error:'No connected players'});return;}const synchronized=load.success||!!r.timeline;
 if(synchronized){try{r.timeline=transition(r.id,r.timeline,load.success?{action:'load',file:load.data.file}:operation as Exclude<typeof operation,{action:'play'}>,serverNow(),targets.length&&targets.every(d=>!d.sync)?0:undefined);r.media=r.timeline.media;}catch{res.status(409).json({error:'A playback change is already scheduled. Try again shortly.'});return;}}
 const legacy=targets.filter(d=>!synchronized||!d.sync);
 r.busy=true;try{if(load.success)await commit();const results=await Promise.all(legacy.map(async d=>{const socket=d.socket!;try{const raw:unknown=await socket.timeout(15000).emitWithAck('agent:command',{id:randomUUID(),sequence:++d.sequence,expiresAt:Date.now()+10000,operation});const p=resultSchema.safeParse(raw);if(p.success&&p.data.ok){if(d.socket===socket){d.status=p.data.status;d.lastReport=Date.now();}return {id:d.id,ok:true};}}catch{}return {id:d.id,ok:false};}));res.json({ok:results.every(x=>x.ok),scheduled:synchronized,scheduledPlayers:targets.length-legacy.length,results});}finally{r.busy=false;}});
 return {drain:storage.drain,checkpoint:commit};
}
