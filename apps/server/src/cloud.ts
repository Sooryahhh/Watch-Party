import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {z} from 'zod';
export function serverConfig(env:NodeJS.ProcessEnv){
 const cloud=env.DEPLOY_MODE==='cloud';
 const port=z.coerce.number().int().min(1).max(65535).parse(env.PORT??4000);
 if(!cloud){if(env.HOST&&env.HOST!=='127.0.0.1')throw Error('Development server must bind to loopback');return {cloud,port,host:'127.0.0.1',origin:env.WEB_ORIGIN??'http://127.0.0.1:5173'};}
 const origin=new URL(env.WEB_ORIGIN??env.RENDER_EXTERNAL_URL??'');
 if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||origin.hostname==='localhost'||origin.hostname==='127.0.0.1')throw Error('Cloud requires public HTTPS origin');
 if(!env.DATABASE_URL||env.REQUIRE_DATABASE!=='true'||env.COOKIE_SECURE!=='true'||env.AGENT_TOKEN||env.OPERATOR_TOKEN)throw Error('Cloud requires database, secure cookies and disabled development credentials');
 if(env.MEDIA_PROVIDER!=='r2'||!env.MEDIA_PUBLIC_URL)throw Error('Cloud requires an explicit private R2 media configuration');
 const db=new URL(env.DATABASE_URL);if(!['postgres:','postgresql:'].includes(db.protocol)||db.hostname.includes('-pooler')||db.searchParams.get('sslmode')!=='verify-full')throw Error('Cloud requires a direct PostgreSQL connection with sslmode=verify-full');
 return {cloud,port,host:'0.0.0.0',origin:origin.origin};
}
export function webRoot(){const root=fileURLToPath(new URL('../../web/dist/',import.meta.url));if(!existsSync(root+'index.html'))throw Error('Build the website before cloud startup');return root;}
