import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const file=fileURLToPath(new URL('../apps/vlc-agent/.env',import.meta.url));
try{
 writeFileSync(file,`AGENT_MODE=room\nVLC_HOST=127.0.0.1\nVLC_PORT=8081\nVLC_AUTO_LAUNCH=1\nVLC_PASSWORD=${randomBytes(32).toString('hex')}\n`,{flag:'wx',mode:0o600});
 console.log('Local VLC configuration created. Sign into the deployed website and run its device pairing commands in this project directory.');
}catch{console.error('Agent setup did not overwrite an existing file. Use a fresh extraction, or back up your old agent configuration first.');process.exitCode=1;}
