import { test } from 'node:test';
import assert from 'node:assert/strict';
import { externalMedia } from '../packages/shared/dist/external-media.js';
import { mediaProvider } from '../apps/server/dist/media/provider.js';
import { validMediaUrl } from '../apps/vlc-agent/dist/vlc/media-url.js';
const entry={file:'external_Open_Movie.mp4',url:'https://cdn.example.com/videos/open.mp4'};
const raw=JSON.stringify([entry]);
const config={MEDIA_SECRET:'a'.repeat(64),EXTERNAL_MEDIA_URLS:raw};
test('empty manifest preserves hosted media mode',()=>{assert.equal(externalMedia(undefined).size,0);assert.deepEqual(mediaProvider({MEDIA_SECRET:'a'.repeat(64)},['demo.mp4']).files,['demo.mp4']);});
test('external and hosted media coexist without signing external URLs',()=>{const provider=mediaProvider(config,['demo.mp4']);assert.deepEqual(provider.files,['demo.mp4',entry.file]);assert.equal(provider.sign(entry.file),entry.url);assert.equal(validMediaUrl(new URL(provider.sign('demo.mp4')),provider.origin),true);assert.throws(()=>provider.sign('unknown.mp4'));});
test('invalid URLs, formats and duplicate entries fail closed',()=>{for(const url of ['http://cdn.example.com/open.mp4','https://127.0.0.1/open.mp4','https://cdn.local/open.mp4','https://user:pass@cdn.example.com/open.mp4','https://cdn.example.com/open.mp4?secret=x','https://cdn.example.com/open.mp4#frag','https://cdn.example.com:8443/open.mp4','https://cdn.example.com/open.m3u8','https://cdn.example.com/open.mkv'])assert.throws(()=>externalMedia(JSON.stringify([{...entry,url}])));assert.throws(()=>externalMedia(JSON.stringify([entry,entry])));assert.throws(()=>externalMedia('{'));assert.throws(()=>externalMedia(JSON.stringify([{...entry,file:'demo.mp4'}])));assert.throws(()=>mediaProvider(config,[entry.file]));});
test('local agent requires exact independent approval',()=>{const u=new URL(entry.url),approved=new Set(externalMedia(raw).values());assert.equal(validMediaUrl(u,'https://other.example.com'),false);assert.equal(validMediaUrl(u,'https://other.example.com',0,Date.now(),approved),true);for(const url of [entry.url+'?x=1',entry.url+'#t','https://cdn.example.com/videos/other.mp4','https://evil.example.com/videos/open.mp4'])assert.equal(validMediaUrl(new URL(url),'https://other.example.com',0,Date.now(),approved),false);});

test('VLC controller sends only approved external video to local VLC and verifies exact identity',async t=>{
 const {createServer}=await import('node:http');const {once}=await import('node:events');const {VLCController}=await import('../apps/vlc-agent/dist/vlc/controller.js');
 let current=entry.url,state='stopped';const commands=[];
 const server=createServer((req,res)=>{const u=new URL(req.url,'http://127.0.0.1');res.setHeader('Content-Type','application/json');if(u.pathname==='/requests/playlist.json'){res.end(JSON.stringify({children:[{id:1,uri:current}]}));return;}const cmd=u.searchParams.get('command');if(cmd)commands.push(cmd);if(cmd==='pl_stop')state='stopped';if(cmd==='in_play'){state='playing';current=u.searchParams.get('input');}res.end(JSON.stringify({state,time:12,length:120,rate:1,currentplid:1,position:.1}));});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
 const vlc=new VLCController({port:server.address().port,password:'test',mediaOrigin:'http://127.0.0.1:8080',approvedExternal:new Set(externalMedia(raw).values())});
 await assert.rejects(vlc.play('https://cdn.example.com/videos/other.mp4'));assert.deepEqual(commands,[]);
 await vlc.play(entry.url);assert.deepEqual(commands,['pl_stop','in_play']);assert.equal((await vlc.getSyncStatus(entry.url)).matches,true);
 current=entry.url+'?changed=1';assert.equal((await vlc.getSyncStatus(entry.url)).matches,false);
});
