import {randomBytes} from 'node:crypto';
import {writeFileSync,existsSync,unlinkSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const server=fileURLToPath(new URL('../apps/server/.env',import.meta.url));
const agent=fileURLToPath(new URL('../apps/vlc-agent/.env',import.meta.url));
if(existsSync(server)||existsSync(agent)){console.error('Existing .env detected; use a fresh extraction or back up and remove both files first.');process.exit(1);}
let created=false;try{writeFileSync(server,'PORT=4000\nHOST=127.0.0.1\nWEB_ORIGIN=http://127.0.0.1:5173\nROOM_MEDIA_FILES=\nMEDIA_PUBLIC_URL=http://127.0.0.1:8080\n',{flag:'wx',mode:0o600});created=true;writeFileSync(agent,`SERVER_URL=http://127.0.0.1:4000\nAGENT_MODE=room\nVLC_HOST=127.0.0.1\nVLC_PORT=8081\nVLC_AUTO_LAUNCH=1\nVLC_PASSWORD=${randomBytes(32).toString('hex')}\nMEDIA_ORIGIN=http://127.0.0.1:8080\n`,{flag:'wx',mode:0o600});console.log('Room configuration created. Generate device credentials from your signed-in browser.');}catch{if(created)unlinkSync(server);console.error('Setup failed');process.exitCode=1;}
