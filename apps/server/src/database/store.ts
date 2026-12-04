import { z } from 'zod';
const uuid=z.string().uuid(), hex=z.string().regex(/^[a-f0-9]{64}$/);
export const snapshotSchema=z.object({
 users:z.array(z.object({id:uuid,name:z.string().regex(/^[A-Za-z0-9_-]{3,32}$/),salt:hex,password:z.string().regex(/^[a-f0-9]{128}$/)})).max(200),
 sessions:z.array(z.object({key:hex,uid:uuid,expires:z.number().int().nonnegative()})).max(1000),
 rooms:z.array(z.object({id:uuid,code:hex,name:z.string().min(1).max(80),host:uuid,media:z.string().regex(/^[A-Za-z0-9_-]+\.(mp4|mkv)$/).nullable()})).max(200),
 members:z.array(z.object({room:uuid,uid:uuid})).max(4000),
 devices:z.array(z.object({id:uuid,owner:uuid,tokenHash:hex})).max(200),
 messages:z.array(z.object({room:uuid,id:uuid,user:uuid,name:z.string(),text:z.string().min(1).max(500),at:z.number().int().nonnegative(),kind:z.literal('chat')})).max(20000),
 catalog:z.array(z.object({name:z.string().regex(/^[A-Za-z0-9_-]+\.(mp4|mkv)$/)})).max(1000)
}).strict();
export type Snapshot=z.infer<typeof snapshotSchema>;
export interface Store { save(snapshot:Snapshot):Promise<void>; }
export const emptySnapshot=():Snapshot=>({users:[],sessions:[],rooms:[],members:[],devices:[],messages:[],catalog:[]});
export function validateSnapshot(value:unknown):Snapshot {
 const s=snapshotSchema.parse(value),users=new Set(s.users.map(u=>u.id)),rooms=new Set(s.rooms.map(r=>r.id)), membership=new Set(s.members.map(m=>m.room+':'+m.uid));
 const unique=(xs:string[])=>new Set(xs).size===xs.length;
 if(!unique(s.users.map(u=>u.id))||!unique(s.users.map(u=>u.name.toLowerCase()))||!unique(s.sessions.map(v=>v.key))||!unique(s.rooms.map(r=>r.id))||!unique(s.rooms.map(r=>r.code))||!unique(s.members.map(m=>m.uid))||!unique(s.devices.map(d=>d.id))||!unique(s.devices.map(d=>d.owner))||!unique(s.messages.map(m=>m.id))||!unique(s.catalog.map(m=>m.name))||s.sessions.some(v=>!users.has(v.uid))||s.rooms.some(r=>!users.has(r.host)||!membership.has(r.id+':'+r.host))||s.members.some(m=>!rooms.has(m.room)||!users.has(m.uid))||s.devices.some(d=>!users.has(d.owner))||s.messages.some(m=>!rooms.has(m.room)||!users.has(m.user)))throw Error('Invalid persistent state references');
 return s;
}
// Each call captures an immutable snapshot at the point of mutation. Writes are FIFO.
// A failed write poisons the queue; the application must stop rather than serve divergent state.
export function writer(store:Store|undefined,capture:()=>Snapshot,onFailure:()=>void){
 let tail=Promise.resolve(),failed=false;
 function commit():Promise<void>{if(!store)return Promise.resolve();if(failed)return Promise.reject(Error('Storage unavailable'));let snapshot:Snapshot;try{snapshot=validateSnapshot(capture());}catch{failed=true;onFailure();return Promise.reject(Error('Storage unavailable'));}const write=tail.then(async()=>{if(failed)throw Error('Storage unavailable');await store.save(snapshot);});tail=write.catch(()=>{if(!failed){failed=true;onFailure();}});return write;}
 return {commit,healthy:()=>!failed,drain:()=>tail};
}
