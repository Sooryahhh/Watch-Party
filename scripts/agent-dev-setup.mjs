import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const server=fileURLToPath(new URL('../apps/server/.env',import.meta.url));
const agent=fileURLToPath(new URL('../apps/vlc-agent/.env',import.meta.url));
if(existsSync(server)||existsSync(agent)){console.error('Existing .env file detected; nothing changed. See README for manual setup.');process.exit(1);}
const token=randomBytes(32).toString('hex'), operator=randomBytes(32).toString('hex'), vlcPassword=randomBytes(32).toString('hex');
let created=false;
try {
 writeFileSync(server,`PORT=4000\nHOST=127.0.0.1\nWEB_ORIGIN=http://127.0.0.1:5173\nAGENT_DEVICE_ID=local-vlc\nAGENT_TOKEN=${token}\nOPERATOR_TOKEN=${operator}\n`,{flag:'wx',mode:0o600});created=true;
 writeFileSync(agent,`SERVER_URL=http://127.0.0.1:4000\nAGENT_DEVICE_ID=local-vlc\nAGENT_TOKEN=${token}\nVLC_HOST=127.0.0.1\nVLC_PORT=8081\nVLC_AUTO_LAUNCH=1\nVLC_PASSWORD=${vlcPassword}\nMEDIA_ORIGIN=http://127.0.0.1:8080\n`,{flag:'wx',mode:0o600});
 console.log('Local server and agent configuration created. Automatic VLC startup enabled; close any manually launched VLC first.');
}catch{if(created)unlinkSync(server);console.error('Configuration setup failed');process.exitCode=1;}
