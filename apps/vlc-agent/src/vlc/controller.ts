import { validMediaUrl } from './media-url.js';
import { setTimeout as delay } from 'node:timers/promises';

export type VLCStatus = { state: 'playing' | 'paused' | 'stopped' | 'unknown'; position: number; duration: number; rate: number };
export type VLCOptions = { host?: string; port?: number; password: string; mediaOrigin?: string; approvedExternal?: ReadonlySet<string>; timeoutMs?: number };
export class VLCController {
  private readonly base: string;
  private readonly auth: string;
  private readonly origin?: string;
  private readonly timeout: number;
  private readonly approvedExternal: ReadonlySet<string>;
  private lastPlaylistId: string | undefined;
  private lastFraction: number | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(options: VLCOptions) {
    if ((options.host ?? '127.0.0.1') !== '127.0.0.1') throw Error('VLC must use 127.0.0.1');
    const port = options.port ?? 8081;
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid VLC port');
    if (!options.password || options.password.length > 256 || /[\r\n\0]/.test(options.password)) throw Error('Invalid VLC password');
    this.base = `http://127.0.0.1:${port}`;
    this.auth = 'Basic ' + Buffer.from(':' + options.password).toString('base64');
    this.timeout = options.timeoutMs ?? 3000;
    this.approvedExternal = new Set(options.approvedExternal ?? []);
    if (!Number.isInteger(this.timeout) || this.timeout < 100 || this.timeout > 30000) throw Error('Invalid timeout');
    if (options.mediaOrigin) {
      const u = new URL(options.mediaOrigin);
      if ((u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === '127.0.0.1')) || u.username || u.password || u.pathname !== '/' || u.search || u.hash) throw Error('Invalid media origin');
      this.origin = u.origin;
    }
  }
  private async request(command?: string, key?: string, value?: string): Promise<VLCStatus> {
    const url = new URL('/requests/status.json', this.base);
    if (command) url.searchParams.set('command', command);
    if (key && value !== undefined) url.searchParams.set(key, value);
    let response: Response;
    try { response = await fetch(url, { headers: { Authorization: this.auth }, redirect: 'error', signal: AbortSignal.timeout(this.timeout) }); }
    catch { throw Error('VLC connection failed or timed out'); }
    if (response.status === 401 || response.status === 403) throw Error('VLC authentication failed');
    if (!response.ok) throw Error('VLC returned an HTTP error');
    let x: Record<string, unknown>;
    try { const data: unknown = await response.json(); if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error(); x = data as Record<string, unknown>; }
    catch { throw Error('Invalid VLC response'); }
    const { time, length, rate, state } = x;
    this.lastPlaylistId = typeof x.currentplid === 'number' || typeof x.currentplid === 'string' ? String(x.currentplid) : undefined;
    this.lastFraction = typeof x.position === 'number' && x.position >= 0 && x.position <= 1 ? x.position : undefined;
    if (typeof time !== 'number' || !Number.isFinite(time) || time < 0 || typeof length !== 'number' || !Number.isFinite(length) || length < 0 || typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0 || typeof state !== 'string') throw Error('Invalid VLC status');
    return { position: time, duration: length, rate, state: state === 'playing' || state === 'paused' || state === 'stopped' ? state : 'unknown' };
  }
  private serial<T>(fn: () => Promise<T>): Promise<T> { const result = this.queue.then(fn); this.queue = result.catch(() => undefined); return result; }
  private async verify(first: VLCStatus, predicate: (s: VLCStatus) => boolean): Promise<VLCStatus> {
    if (predicate(first)) return first;
    for (let i = 0; i < 6; i++) { await delay(250); const status = await this.request(); if (predicate(status)) return status; }
    throw Error('VLC did not reach the requested state');
  }
  // Read only the selected URI locally. Never return or log playlist metadata or tokens.
  getSyncStatus(mediaUrl: string) { return this.serial(async () => {
    const status = await this.request();
    const fraction = this.lastFraction;
    const id = this.lastPlaylistId;
    const sampledAt = performance.now();
    if (status.state === 'stopped' || !id || id === '-1') return {status, matches:false, sampledAt};
    let matches = false;
    const wanted = new URL(mediaUrl);
    try {
      const response = await fetch(new URL('/requests/playlist.json',this.base), {headers:{Authorization:this.auth},redirect:'error',signal:AbortSignal.timeout(this.timeout)});
      if (!response.ok) throw Error();
      const tree: unknown = await response.json();
      const stack: unknown[] = [tree]; let visited=0;
      while(stack.length && visited++<10000){const n=stack.pop();if(!n||typeof n!=='object')continue;if(Array.isArray(n)){for(const c of n)stack.push(c);continue;}const item=n as Record<string,unknown>;
        if(String(item.id)===id&&typeof item.uri==='string'){const actual=new URL(item.uri);matches=this.approvedExternal.has(wanted.href)?actual.href===wanted.href&&validMediaUrl(actual,this.origin,5,Date.now(),this.approvedExternal):actual.origin===wanted.origin&&actual.pathname===wanted.pathname&&validMediaUrl(actual,this.origin,5);break;}
        if(Array.isArray(item.children))stack.push(item.children);
      }
    } catch { throw Error('Unable to verify VLC media identity'); }
    const precise=fraction===undefined?status.position:fraction*status.duration;
    return {status:{...status,position:Math.abs(precise-status.position)<=1.5?precise:status.position},matches,sampledAt};
  }); }
  setRate(rate:number) { return this.serial(async()=>{
    if(!Number.isFinite(rate)||rate<0.95||rate>1.05)throw Error('Invalid correction rate');
    return this.verify(await this.request('rate','val',String(rate)),s=>Math.abs(s.rate-rate)<0.01);
  }); }
  getStatus() { return this.serial(() => this.request()); }
  pause() { return this.serial(async () => this.verify(await this.request('pl_forcepause'), s => s.state === 'paused')); }
  resume() { return this.serial(async () => this.verify(await this.request('pl_forceresume'), s => s.state === 'playing')); }
  stop() { return this.serial(async () => this.verify(await this.request('pl_stop'), s => s.state === 'stopped')); }
  seek(seconds: number) { return this.serial(async () => {
    if (!Number.isFinite(seconds) || seconds < 0 || !Number.isInteger(seconds)) throw Error('Seek must be a nonnegative whole second');
    const before = await this.request();
    if (before.duration <= 0 || seconds >= before.duration || before.state === 'stopped' || before.state === 'unknown') throw Error('Seek outside playable media');
    return this.verify(await this.request('seek', 'val', String(seconds)), s => (s.state === 'playing' || s.state === 'paused') && Math.abs(s.position - seconds) <= 2);
  }); }
  play(url: string) { return this.serial(async () => {
    let u: URL;
    try { u = new URL(url); } catch { throw Error('Invalid media URL'); }
    if (!validMediaUrl(u,this.origin,0,Date.now(),this.approvedExternal)) throw Error('Invalid or expired signed media URL');
    // Stop existing playback first so an old playing status cannot validate this request.
    await this.verify(await this.request('pl_stop'), s => s.state === 'stopped');
    return this.verify(await this.request('in_play', 'input', u.href), s => s.state === 'playing' && s.duration > 0);
  }); }
}
