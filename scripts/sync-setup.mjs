import {readFileSync,writeFileSync,existsSync,copyFileSync,constants} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const server=fileURLToPath(new URL('../apps/server/.env',import.meta.url));
const agent=fileURLToPath(new URL('../apps/vlc-agent/.env',import.meta.url));
const raw=process.argv[2]??'8080',port=Number(raw);
if(!/^\d+$/.test(raw)||!Number.isInteger(port)||port<1024||port>65535||[4000,5173,8081].includes(port)){console.error('Choose a free media port between 1024 and 65535, different from 4000, 5173 and 8081.');process.exit(1);}
if(!existsSync(server)||!existsSync(agent)){console.error('Run npm run room:setup first.');process.exit(1);}
const text=readFileSync(server,'utf8'),agentText=readFileSync(agent,'utf8');
if(/^ROOM_MEDIA_FILES=\S+/m.test(text)||/^MEDIA_SECRET=\S+/m.test(text)){console.error('Media configuration already exists. Keep it, or configure demo media manually.');process.exit(1);}
if(!/^ROOM_MEDIA_FILES=[ \t\r]*$/m.test(text)||!/^MEDIA_PUBLIC_URL=http:\/\/127\.0\.0\.1:8080\r?$/m.test(text)||!/^MEDIA_ORIGIN=http:\/\/127\.0\.0\.1:8080\r?$/m.test(agentText)){console.error('Expected fresh local room configuration.');process.exit(1);}
const secret=randomBytes(32).toString('hex'),origin=`http://127.0.0.1:${port}`;
try{copyFileSync(server,server+'.sync-backup',constants.COPYFILE_EXCL);copyFileSync(agent,agent+'.sync-backup',constants.COPYFILE_EXCL);}catch{console.error('Backup already exists or cannot be created. No configuration changed.');process.exit(1);}
try{
writeFileSync(server,text.replace(/^ROOM_MEDIA_FILES=[^\r\n]*/m,'ROOM_MEDIA_FILES=demo.mp4').replace(/^MEDIA_PUBLIC_URL=[^\r\n]*/m,'MEDIA_PUBLIC_URL='+origin).replace(/^MEDIA_SECRET=[^\r\n]*\r?\n?/m,'')+'\nMEDIA_SECRET='+secret+'\n',{mode:0o600});
writeFileSync(agent,agentText.replace(/^MEDIA_ORIGIN=[^\r\n]*/m,'MEDIA_ORIGIN='+origin),{mode:0o600});
}catch{try{writeFileSync(server,text,{mode:0o600});writeFileSync(agent,agentText,{mode:0o600});}catch{}console.error('Setup failed. Restore the private .sync-backup files if necessary.');process.exit(1);}
console.log('Demo media catalog enabled at '+origin+'. Start the Nginx fixture in WSL using bash scripts/demo-media.sh.');
