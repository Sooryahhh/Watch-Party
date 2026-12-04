import type { Express, RequestHandler } from 'express';
import type { Server, Socket } from 'socket.io';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { actionSchema, deviceSchema, tokenSchema, reportSchema, resultSchema, type AgentStatus } from '@watch/shared';
function equal(a: unknown,b:string) { return typeof a==='string' && Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b)); }
// Separate loopback-only development operator API; no browser or public room privileges.
export function installAgent(app:Express,io:Server,env:NodeJS.ProcessEnv) {
 const agentToken=env.AGENT_TOKEN, operatorToken=env.OPERATOR_TOKEN, device=env.AGENT_DEVICE_ID ?? 'local-vlc';
 if (!agentToken && !operatorToken) return;
 if (!tokenSchema.safeParse(agentToken).success || !tokenSchema.safeParse(operatorToken).success || agentToken===operatorToken || !deviceSchema.safeParse(device).success) throw Error('Invalid agent/operator configuration');
 const ns=io.of('/agent'); let active:Socket|undefined; let status:AgentStatus|null=null; let lastReport:number|null=null; let sequence=0; let busy=false;
 ns.use((socket,next)=>{const a=socket.handshake.auth; if(socket.handshake.headers.origin || !equal(a.token,agentToken!) || a.deviceId!==device) return next(Error('Unauthorized agent')); next();});
 ns.on('connection',socket=>{
   if(active){socket.disconnect(true);return;}
   active=socket; status=null; lastReport=null;
   socket.on('agent:report',(data:unknown)=>{if(active!==socket)return;const parsed=reportSchema.safeParse(data);if(parsed.success){status=parsed.data.status;lastReport=Date.now();}});
   socket.on('disconnect',()=>{if(active===socket){active=undefined;status=null;lastReport=null;}});
   socket.emit('agent:registered',{deviceId:device});
 });
 const guard:RequestHandler=(req,res,next)=>{
   if(!['127.0.0.1','::ffff:127.0.0.1','::1'].includes(req.socket.remoteAddress??'') || req.headers.origin || !equal(req.headers.authorization,`Bearer ${operatorToken}`)){res.sendStatus(403);return;} next();
 };
 app.get('/api/dev/agent',guard,(_req,res)=>{res.set('Cache-Control','no-store').json({connected:Boolean(active),deviceId:device,status,lastReport});});
 app.post('/api/dev/agent/command',guard,async(req,res)=>{
   const parsed=actionSchema.safeParse(req.body); if(!parsed.success){res.sendStatus(400);return;} if(!active){res.sendStatus(503);return;} if(busy){res.sendStatus(409);return;}
   busy=true;const target=active;
   try {const raw:unknown=await target.timeout(15000).emitWithAck('agent:command',{id:randomUUID(),sequence:++sequence,expiresAt:Date.now()+10000,operation:parsed.data}); const result=resultSchema.safeParse(raw); if(!result.success){res.sendStatus(502);return;} if(active===target && result.data.ok){status=result.data.status;lastReport=Date.now();} res.status(result.data.ok?200:502).json(result.data);}
   catch{res.status(504).json({ok:false,error:'offline'});}finally{busy=false;}
 });
}
