import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { VLCController } from '../apps/vlc-agent/dist/vlc/controller.js';
const password='test-only';
async function fixture(t, mode='normal') {
  let state='playing', time=120; const commands=[];
  const server=createServer((req,res)=>{
    if(req.headers.authorization !== 'Basic '+Buffer.from(':'+password).toString('base64')) {res.writeHead(401).end();return;}
    if(mode==='redirect'){res.writeHead(302,{Location:'http://127.0.0.1:1/'}).end();return;}
    if(mode==='bad'){res.end('not json');return;}
    const u=new URL(req.url,'http://127.0.0.1');const cmd=u.searchParams.get('command');commands.push(cmd);
    if(mode!=='ignore') {if(cmd==='pl_forcepause') state='paused'; if(cmd==='pl_forceresume'||cmd==='in_play')state='playing';if(cmd==='pl_stop')state='stopped';if(cmd==='seek')time=Number(u.searchParams.get('val'));}
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({state,time,length:600,rate:1}));
  });server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
  const opts={port:server.address().port,password,mediaOrigin:'http://127.0.0.1:8080'};return {vlc:new VLCController(opts),opts,commands};
}
test('reject non-loopback control host',()=>assert.throws(()=>new VLCController({host:'0.0.0.0',password}))); 
test('reject missing password',()=>assert.throws(()=>new VLCController({password:''})));
test('reject invalid port',()=>assert.throws(()=>new VLCController({password,port:70000})));
test('reject remote cleartext media origin',()=>assert.throws(()=>new VLCController({password,mediaOrigin:'http://example.com'})));
test('status parsed and raw media metadata omitted',async t=>{const {vlc}=await fixture(t);assert.deepEqual(await vlc.getStatus(),{state:'playing',position:120,duration:600,rate:1});});
test('pause and resume are verified',async t=>{const {vlc}=await fixture(t);assert.equal((await vlc.pause()).state,'paused');assert.equal((await vlc.resume()).state,'playing');});
test('seek and stop',async t=>{const {vlc}=await fixture(t);assert.equal((await vlc.seek(30)).position,30);assert.equal((await vlc.stop()).state,'stopped');});
test('reject invalid seeks',async t=>{const {vlc}=await fixture(t);await assert.rejects(vlc.seek(-1));await assert.rejects(vlc.seek(601));});
test('wrong password rejected',async t=>{const {opts}=await fixture(t);await assert.rejects(new VLCController({...opts,password:'wrong'}).getStatus(),/authentication/);});
test('reject malformed status',async t=>{const {vlc}=await fixture(t,'bad');await assert.rejects(vlc.getStatus(),/Invalid VLC response/);});
test('reject redirects',async t=>{const {vlc}=await fixture(t,'redirect');await assert.rejects(vlc.getStatus(),/connection failed/);});
test('do not report ignored pause successful',async t=>{const {vlc}=await fixture(t,'ignore');await assert.rejects(vlc.pause(),/requested state/);});
test('serialize concurrent controls',async t=>{const {vlc}=await fixture(t);const [a,b]=await Promise.all([vlc.pause(),vlc.resume()]);assert.equal(a.state,'paused');assert.equal(b.state,'playing');});
test('reject untrusted or expired media',async t=>{const {vlc,commands}=await fixture(t);await assert.rejects(vlc.play('file:///etc/passwd'));await assert.rejects(vlc.play('http://127.0.0.1:8080/movies/test.mp4?token='+'a'.repeat(22)+'&expires=1'));assert.equal(commands.length,0);});
test('signed URL play stops previous media',async t=>{const {vlc,commands}=await fixture(t);assert.equal((await vlc.play('http://127.0.0.1:8080/movies/test.mp4?token='+'a'.repeat(22)+'&expires='+(Math.floor(Date.now()/1000)+60))).state,'playing');assert.deepEqual(commands,['pl_stop','in_play']);});
