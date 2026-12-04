import {createHash,createHmac} from 'node:crypto';
import {externalMedia} from '@watch/shared';
const name=/^[A-Za-z0-9_-]+\.(mp4|mkv)$/;
const hmac=(key:string|Buffer,data:string)=>createHmac('sha256',key).update(data).digest();
const sha=(data:string)=>createHash('sha256').update(data).digest('hex');
const encode=(s:string)=>encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
export function mediaProvider(env:NodeJS.ProcessEnv,catalog:string[]){
 const external=externalMedia(env.EXTERNAL_MEDIA_URLS);
 if([...external.keys()].some(file=>catalog.includes(file)))throw Error('External media conflicts with hosted catalogue');
 const hosted=hostedMediaProvider(env,catalog);
 return {origin:hosted.origin,files:[...catalog,...external.keys()],sign(file:string,now=Date.now()){
  return external.get(file)??hosted.sign(file,now);
 }};
}
function hostedMediaProvider(env:NodeJS.ProcessEnv,catalog:string[]){
 const mode=env.MEDIA_PROVIDER??'nginx';
 const origin=new URL(env.MEDIA_PUBLIC_URL??'http://127.0.0.1:8080');
 if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||(origin.protocol!=='https:'&&!(origin.protocol==='http:'&&origin.hostname==='127.0.0.1')))throw Error('Invalid media origin');
 if(mode==='nginx'){
  const secret=env.MEDIA_SECRET;if(catalog.length&&!/^[a-fA-F0-9]{64}$/.test(secret??''))throw Error('Configure MEDIA_SECRET for room media');
  return {origin:origin.origin,sign(file:string,now=Date.now()){if(!name.test(file)||!catalog.includes(file))throw Error('Unknown media');const uri='/movies/'+file,expires=Math.floor(now/1000)+14400;const token=createHash('md5').update(`${expires}|${uri}|${secret}`).digest('base64url');return `${origin.origin}${uri}?token=${token}&expires=${expires}`;}};
 }
 if(mode!=='r2')throw Error('Invalid MEDIA_PROVIDER');
 const bucket=env.R2_BUCKET??'',access=env.R2_ACCESS_KEY_ID??'',secret=env.R2_SECRET_ACCESS_KEY??'';
 if(!/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(origin.origin)||!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)||!/^[A-Za-z0-9]{16,128}$/.test(access)||!secret||/[\r\n]/.test(secret))throw Error('Invalid R2 configuration');
 return {origin:origin.origin,sign(file:string,now=Date.now()){
  if(!name.test(file)||!catalog.includes(file))throw Error('Unknown media');
  const stamp=new Date(now).toISOString().replace(/[:-]|\.\d{3}/g,''),day=stamp.slice(0,8),scope=`${day}/auto/s3/aws4_request`;
  const uri=`/${bucket}/movies/${file}`;
  const params:Record<string,string>={'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':`${access}/${scope}`,'X-Amz-Date':stamp,'X-Amz-Expires':'14400','X-Amz-SignedHeaders':'host'};
  const query=Object.keys(params).sort().map(k=>`${encode(k)}=${encode(params[k]!)}`).join('&');
  const canonical=`GET\n${uri}\n${query}\nhost:${origin.host}\n\nhost\nUNSIGNED-PAYLOAD`;
  const stringToSign=`AWS4-HMAC-SHA256\n${stamp}\n${scope}\n${sha(canonical)}`;
  const signingKey=hmac(hmac(hmac(hmac('AWS4'+secret,day),'auto'),'s3'),'aws4_request');
  return `${origin.origin}${uri}?${query}&X-Amz-Signature=${hmac(signingKey,stringToSign).toString('hex')}`;
 }};
}
