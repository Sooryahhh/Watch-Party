import {emptySnapshot,validateSnapshot,type Snapshot,type Store} from './store.js';
type Result={rows:Record<string,unknown>[]};
type Client={connect():Promise<void>;query(sql:string,values?:unknown[]):Promise<Result>;end():Promise<void>;on(event:'error',handler:()=>void):void};
// The pg driver is loaded only in database mode; memory-mode tests need no external service.
const schema=`CREATE SCHEMA IF NOT EXISTS watch_party;
CREATE TABLE IF NOT EXISTS watch_party.schema_version (id integer PRIMARY KEY CHECK(id=1), version integer NOT NULL);
INSERT INTO watch_party.schema_version VALUES(1,1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS watch_party.users (id uuid PRIMARY KEY,name text NOT NULL,salt text NOT NULL,password text NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS wp_users_name ON watch_party.users(lower(name));
CREATE TABLE IF NOT EXISTS watch_party.sessions (key text PRIMARY KEY,uid uuid NOT NULL REFERENCES watch_party.users(id),expires bigint NOT NULL);
CREATE TABLE IF NOT EXISTS watch_party.rooms (id uuid PRIMARY KEY,code text UNIQUE NOT NULL,name text NOT NULL,host uuid NOT NULL REFERENCES watch_party.users(id),media text);
CREATE TABLE IF NOT EXISTS watch_party.members (room uuid NOT NULL REFERENCES watch_party.rooms(id),uid uuid PRIMARY KEY REFERENCES watch_party.users(id));
CREATE TABLE IF NOT EXISTS watch_party.devices (id uuid PRIMARY KEY,owner uuid UNIQUE NOT NULL REFERENCES watch_party.users(id),"tokenHash" text NOT NULL);
CREATE TABLE IF NOT EXISTS watch_party.messages (id uuid PRIMARY KEY,room uuid NOT NULL REFERENCES watch_party.rooms(id),"user" uuid NOT NULL REFERENCES watch_party.users(id),name text NOT NULL,text text NOT NULL,at bigint NOT NULL,kind text NOT NULL CHECK(kind='chat'));
CREATE INDEX IF NOT EXISTS wp_messages_room_at ON watch_party.messages(room,at);
CREATE TABLE IF NOT EXISTS watch_party.catalog (name text PRIMARY KEY);`;
const definitions=[
 ['users','id','id uuid,name text,salt text,password text'],
 ['sessions','key','key text,uid uuid,expires bigint'],
 ['rooms','id','id uuid,code text,name text,host uuid,media text'],
 ['members','uid','room uuid,uid uuid'],
 ['devices','id','id uuid,owner uuid,"tokenHash" text'],
 ['messages','id','room uuid,id uuid,"user" uuid,name text,text text,at bigint,kind text'],
 ['catalog','name','name text']
] as const;
// Single-writer dev baseline. All changes to the bounded relational tables commit atomically.
// Diff rows using primary keys; deletion order respects foreign keys and device rotation.
export async function openPostgres(url:string,onFailure:()=>void):Promise<Store & {initial:Snapshot;close():Promise<void>}>{
 let parsed:URL;try{parsed=new URL(url);}catch{throw Error('Invalid database URL');}
 if(!['postgres:','postgresql:'].includes(parsed.protocol))throw Error('Invalid database URL');
 const moduleName='pg';const driver=await import(moduleName) as {Client:new(options:Record<string,unknown>)=>Client;default?:{Client:new(options:Record<string,unknown>)=>Client}};
 const Driver=driver.Client??driver.default?.Client;if(!Driver)throw Error('PostgreSQL driver unavailable');
 const client=new Driver({connectionString:url,connectionTimeoutMillis:5000,statement_timeout:10000,query_timeout:15000});
 let closing=false;client.on('error',()=>{if(!closing)onFailure();});
 try{
  await client.connect();
  const lock=await client.query('SELECT pg_try_advisory_lock(781634298) AS locked');if(lock.rows[0]?.locked!==true)throw Error('Database already has a Watch Party writer');
  await client.query('BEGIN');try{await client.query(schema);const v=await client.query('SELECT version FROM watch_party.schema_version WHERE id=1');if(v.rows[0]?.version!==1)throw Error('Unsupported database schema');await client.query('COMMIT');}catch(e){await client.query('ROLLBACK');throw e;}
  const raw:Record<string,unknown>=emptySnapshot();
  for(const [table] of definitions){const r=await client.query(`SELECT * FROM watch_party.${table}${table==='messages'?' ORDER BY at,id':''}`);raw[table]=r.rows.map(row=>({...row,...(table==='sessions'?{expires:Number(row.expires)}:table==='messages'?{at:Number(row.at)}:{})}));}
  const initial=validateSnapshot(raw);
  return {initial,async close(){closing=true;await client.end();},async save(snapshot){const s=validateSnapshot(snapshot);await client.query('BEGIN');try{
   for(const [table,key,types] of [...definitions].reverse())await client.query(`DELETE FROM watch_party.${table} AS old WHERE NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($1::jsonb) AS new(${types}) WHERE new.${key}=old.${key})`,[JSON.stringify(s[table])]);
   for(const [table,key,types] of definitions){const cols=types.split(',').map(t=>t.split(' ')[0]!);const updates=cols.filter(c=>c!==key);const conflict=updates.length?`DO UPDATE SET ${updates.map(c=>`${c}=EXCLUDED.${c}`).join(',')} WHERE (${updates.map(c=>`existing.${c}`).join(',')}) IS DISTINCT FROM (${updates.map(c=>`EXCLUDED.${c}`).join(',')})`:'DO NOTHING';await client.query(`INSERT INTO watch_party.${table} AS existing (${cols.join(',')}) SELECT ${cols.join(',')} FROM jsonb_to_recordset($1::jsonb) AS incoming(${types}) WHERE true ON CONFLICT (${key}) ${conflict}`,[JSON.stringify(s[table])]);}
   await client.query('COMMIT');}catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}}};
 }catch(e){closing=true;try{await client.end();}catch{}throw e;}
}
