import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import express from 'express';
import { Server } from 'socket.io';
import { io as client } from 'socket.io-client';
import { installAgent } from '../apps/server/dist/websocket/agent.js';
import { startSession } from '../apps/vlc-agent/dist/websocket/session.js';
const token='a'.repeat(64), operator='b'.repeat(64), deviceId='local-vlc';
const status={state:'playing',position:30,duration:600,rate:1};
async function eventually(fn){for(let i=0;i<100;i++){if(await fn())return;await sleep(50);}throw Error('condition timed out');}
async function setup(t){const app=express();app.use(express.json({limit:'4kb'}));const http=createServer(app);const io=new Server(http);installAgent(app,io,{AGENT_TOKEN:token,OPERATOR_TOKEN:operator});http.listen(0,'127.0.0.1');await once(http,'listening');const url=`http://127.0.0.1:${http.address().port}`;t.after(()=>new Promise(r=>io.close(r)));return {io,url,call:(op,auth=operator)=>fetch(url+'/api/dev/agent'+(op?'/command':''),{method:op?'POST':'GET',headers:{Authorization:`Bearer ${auth}`,'Content-Type':'application/json'},...(op?{body:JSON.stringify(op)}:{})})};}
test('real Socket.IO: unauthorized agent and operator rejected, command and report delivered, disconnect reflected',async t=>{
 const {url,call}=await setup(t);
 assert.equal((await call(undefined,'bad')).status,403);
 assert.equal((await call({action:'pause'})).status,503);
 for(const auth of [{token:'bad',deviceId},{token,deviceId:'wrong'}]){const bad=client(url+'/agent',{auth,transports:['websocket'],reconnection:false});try{await once(bad,'connect_error');}finally{bad.disconnect();}}
 let pauses=0;
 const fake={getStatus:async()=>status,pause:async()=>{pauses++;return {...status,state:'paused'};},resume:async()=>status,seek:async n=>({...status,position:n}),stop:async()=>({...status,state:'stopped'}),play:async()=>{throw Error('mock failure');}};
 const close=startSession(fake,{SERVER_URL:url,AGENT_TOKEN:token});t.after(close);
 await eventually(async()=> (await (await call()).json()).connected);
 await eventually(async()=> (await (await call()).json()).status!==null);
 assert.equal((await call({action:'seek',position:-1})).status,400);
 const pause=await call({action:'pause'});assert.equal(pause.status,200);assert.equal((await pause.json()).status.state,'paused');assert.equal(pauses,1);
 const seek=await call({action:'seek',position:300});assert.equal(seek.status,200);assert.equal((await seek.json()).status.position,300);
 const failed=await call({action:'play',url:'http://127.0.0.1:8080/movies/test.mp4'});assert.equal(failed.status,502);assert.equal((await failed.json()).error,'failed');
 close();await eventually(async()=> !(await (await call()).json()).connected);
});
test('agent rejects replayed, expired, malformed and stale commands over real sockets',async t=>{
 const {io,url,call}=await setup(t);let calls=0;const fake={getStatus:async()=>status,pause:async()=>{calls++;return status;}};
 const close=startSession(fake,{SERVER_URL:url,AGENT_TOKEN:token});t.after(close);
 await eventually(async()=> (await (await call()).json()).connected);await sleep(100);
 const s=[...io.of('/agent').sockets.values()][0];const command={id:randomUUID(),sequence:1,expiresAt:Date.now()+10000,operation:{action:'pause'}};
 const send=c=>s.timeout(3000).emitWithAck('agent:command',c);
 assert.equal((await send(command)).ok,true);assert.equal((await send(command)).error,'stale');assert.equal((await send({...command,id:randomUUID(),sequence:1})).error,'stale');assert.equal((await send({...command,id:randomUUID(),sequence:2,expiresAt:Date.now()-100})).error,'stale');assert.equal((await send({})).error,'invalid');assert.equal(calls,1);
});
test('agent reconnects and registers after unexpected transport closure',async t=>{
 const {io,url,call}=await setup(t);const fake={getStatus:async()=>status,pause:async()=>({...status,state:'paused'})};
 const close=startSession(fake,{SERVER_URL:url,AGENT_TOKEN:token});t.after(close);
 await eventually(async()=> (await (await call()).json()).connected);
 const original=[...io.of('/agent').sockets.values()][0];original.conn.close();
 await eventually(async()=>{const next=[...io.of('/agent').sockets.values()][0];return next&&next.id!==original.id;});
 await sleep(100);const response=await call({action:'pause'});assert.equal(response.status,200);assert.equal((await response.json()).status.state,'paused');
});
