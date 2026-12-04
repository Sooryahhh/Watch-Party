import 'dotenv/config';
import {externalMedia} from '@watch/shared';
import { startSession } from './websocket/session.js';
import { createSupervisor, findVlc } from './vlc/supervisor.js';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { VLCController } from './vlc/controller.js';

// Manual local diagnostic only. No network command listener is exposed.
async function main() {
  const env = process.env;
  const password = env.VLC_PASSWORD;
  if (!password) throw Error('Set VLC_PASSWORD in the agent configuration before running the agent');
  console.log(findVlc(env) ? 'VLC executable found' : 'VLC executable not found in standard locations; checking API anyway');
  const vlc = new VLCController({host:env.VLC_HOST, port:Number(env.VLC_PORT ?? 8081), password, mediaOrigin:env.MEDIA_ORIGIN ?? 'http://127.0.0.1:8080', approvedExternal:new Set(externalMedia(env.EXTERNAL_MEDIA_URLS).values())});
  if (env.AGENT_TOKEN) {
    const supervisor=createSupervisor(vlc,env,password);
    const closeSession=startSession(vlc,env);
    const close=()=>{closeSession();supervisor?.close();};
    supervisor?.start();
    process.once('SIGINT',close); process.once('SIGTERM',close);
    console.log('Network agent mode; Ctrl+C to stop');
    return;
  }
  console.log('Local VLC diagnostic. Commands: status, pause, resume, seek 30, stop, quit.');
  try { console.log(await vlc.getStatus()); } catch (error) { console.log((error as Error).message); }
  const rl = createInterface({input:stdin,output:stdout});
  try {
    while (true) {
      const line = (await rl.question('vlc> ')).trim();
      if (line === 'quit' || line === 'exit') break;
      try {
        if (line === 'status') console.log(await vlc.getStatus());
        else if (line === 'pause') console.log(await vlc.pause());
        else if (line === 'resume') console.log(await vlc.resume());
        else if (line === 'stop') console.log(await vlc.stop());
        else if (/^seek \d+$/.test(line)) console.log(await vlc.seek(Number(line.slice(5))));
        else console.log('Unknown command');
      } catch (error) { console.log((error as Error).message); }
    }
  } finally { rl.close(); }
}
main().catch(() => { console.error('Agent stopped: check VLC configuration and terminal input.'); process.exitCode=1; });
