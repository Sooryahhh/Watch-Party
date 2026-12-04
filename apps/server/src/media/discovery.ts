// Metadata only: no arbitrary upstream URLs or playback links are accepted.
export type DiscoveryMovie = {id:string;title:string;year:string;description:string;language:string;rating?:number;poster?:string;backdrop?:string;file?:string;source:string};
const image=(value:unknown,size:string)=>typeof value==='string'&&/^\/[A-Za-z0-9_-]+\.(jpg|png|webp)$/.test(value)?`https://image.tmdb.org/t/p/${size}${value}`:undefined;
export function normalizeMovies(raw:unknown,malayalam:boolean,files:ReadonlyMap<number,string>):DiscoveryMovie[]{
 const rows=(raw as {results?:unknown}|null)?.results;if(!Array.isArray(rows))throw Error('Invalid metadata response');
 const result:DiscoveryMovie[]=[];const seen=new Set<number>();
 for(const item of rows.slice(0,40)){
  if(!item||typeof item!=='object'||item.adult!==false||!Number.isSafeInteger(item.id)||item.id<=0||seen.has(item.id)||typeof item.title!=='string'||!item.title.trim()||typeof item.original_language!=='string'||(malayalam&&item.original_language!=='ml'))continue;
  seen.add(item.id);result.push({id:`tmdb:${item.id}`,title:item.title.slice(0,200),year:typeof item.release_date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(item.release_date)?item.release_date.slice(0,4):'',description:typeof item.overview==='string'?item.overview.slice(0,2000):'',language:item.original_language.slice(0,12),rating:typeof item.vote_average==='number'&&Number.isFinite(item.vote_average)&&item.vote_average>=0&&item.vote_average<=10?item.vote_average:undefined,poster:image(item.poster_path,'w342'),backdrop:image(item.backdrop_path,'w780'),file:files.get(item.id),source:`https://www.themoviedb.org/movie/${item.id}`});
 }
 return result;
}
export function movieMappings(raw:string|undefined,catalog:string[]):ReadonlyMap<number,string>{
 const map=new Map<number,string>();if(!raw?.trim())return map;
 const obj:unknown=JSON.parse(raw);if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).length>1000)throw Error('Invalid TMDB_MEDIA_MAP');
 for(const [id,file] of Object.entries(obj)){if(!/^[1-9]\d{0,14}$/.test(id)||!Number.isSafeInteger(Number(id))||typeof file!=='string'||!catalog.includes(file))throw Error('Invalid TMDB_MEDIA_MAP');map.set(Number(id),file);}return map;
}
export function createDiscovery(token:string|undefined,files:ReadonlyMap<number,string>,request:typeof fetch=fetch){
 const cache=new Map<string,{expires:number;movies:DiscoveryMovie[]}>();let active=0;let windowStart=0;let count=0;
 return {enabled:!!token,async search(query:string,malayalam:boolean,page:number){
  if(!token) return {enabled:false,movies:[] as DiscoveryMovie[]};
  if(query.length>100||!Number.isInteger(page)||page<1||page>10)throw Error('Invalid discovery request');
  const key=JSON.stringify([query,malayalam,page]);const now=Date.now();const cached=cache.get(key);if(cached&&cached.expires>now)return {enabled:true,movies:cached.movies};
  if(now-windowStart>=60000){windowStart=now;count=0;}if(active>=3||count>=30)throw Error('Metadata busy');active++;count++;
  try{const url=new URL(query?'https://api.themoviedb.org/3/search/movie':'https://api.themoviedb.org/3/discover/movie');url.searchParams.set('include_adult','false');url.searchParams.set('language','en-US');url.searchParams.set('page',String(page));if(query)url.searchParams.set('query',query);else{url.searchParams.set('sort_by','popularity.desc');if(malayalam)url.searchParams.set('with_original_language','ml');}
   const response=await request(url,{headers:{Authorization:`Bearer ${token}`,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(7000)});if(!response.ok)throw Error('Metadata unavailable');const movies=normalizeMovies(await response.json(),malayalam,files);if(cache.size>=100)cache.delete(cache.keys().next().value!);cache.set(key,{expires:now+300000,movies});return {enabled:true,movies};
  }finally{active--;}
 }};
}
