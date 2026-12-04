// Validate shape, origin and expiry locally. Object storage verifies signatures.
export function validMediaUrl(u:URL,origin?:string,margin=0,now=Date.now(),approved:ReadonlySet<string>=new Set()):boolean{
 if(u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!u.search&&approved.has(u.href))return true;
 if(!origin||u.origin!==origin||u.username||u.password||u.hash||u.href.length>2048)return false;
 const q=u.searchParams,keys=[...q.keys()];if(new Set(keys).size!==keys.length)return false;
 if(/^\/movies\/[A-Za-z0-9_-]+\.(mp4|mkv)$/.test(u.pathname)){
  const expires=Number(q.get('expires'));return keys.length===2&&/^[A-Za-z0-9_-]{22}$/.test(q.get('token')??'')&&Number.isSafeInteger(expires)&&expires>Math.floor(now/1000)+margin;
 }
 if(!/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(origin)||!/^\/[a-z0-9][a-z0-9-]{1,61}[a-z0-9]\/movies\/[A-Za-z0-9_-]+\.(mp4|mkv)$/.test(u.pathname))return false;
 const stamp=q.get('X-Amz-Date')??'',expiry=Number(q.get('X-Amz-Expires'));
 if(!/^\d{8}T\d{6}Z$/.test(stamp))return false;
 const start=Date.parse(stamp.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,'$1-$2-$3T$4:$5:$6Z'));
 return keys.length===6&&q.get('X-Amz-Algorithm')==='AWS4-HMAC-SHA256'&&q.get('X-Amz-SignedHeaders')==='host'&&/^[A-Za-z0-9]{16,128}\/\d{8}\/auto\/s3\/aws4_request$/.test(q.get('X-Amz-Credential')??'')&&/^[a-f0-9]{64}$/.test(q.get('X-Amz-Signature')??'')&&Number.isInteger(expiry)&&expiry>0&&expiry<=14400&&start<=now+300000&&start+expiry*1000>now+margin*1000;
}
