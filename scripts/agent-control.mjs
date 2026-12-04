// Local operator CLI. Token stays in the environment, never in browser storage.
import { fileURLToPath } from 'node:url';
if(!process.env.OPERATOR_TOKEN){try{process.loadEnvFile(fileURLToPath(new URL('../apps/server/.env',import.meta.url)));}catch{}}
const token=process.env.OPERATOR_TOKEN;
if(!/^[a-fA-F0-9]{64}$/.test(token??'')) { console.error('Set OPERATOR_TOKEN in this terminal');process.exit(1); }
const [action,arg]=process.argv.slice(2);
let body;
if(action==='seek') body={action,position:Number(arg)};
else if(action==='play') body={action,url:arg};
else if(['pause','resume','stop'].includes(action)) body={action};
else if(action!=='status'){console.error('Usage: node scripts/agent-control.mjs status|pause|resume|seek <seconds>|stop|play <signed-url>');process.exit(1);}
try {
 const response=await fetch('http://127.0.0.1:4000/api/dev/agent'+(body?'/command':''),{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(17000)});
 const result=await response.json().catch(()=>({error:`HTTP ${response.status}`}));console.log(JSON.stringify(result,null,2));if(!response.ok)process.exitCode=1;
}catch{console.error('Operator request failed');process.exitCode=1;}
