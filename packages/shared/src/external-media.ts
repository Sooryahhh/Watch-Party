/** Explicit operator and local-agent allowlist for authorized, immutable direct video files.
 * No user-supplied URLs, credentials, signed tokens, manifests or automatic URL discovery.
 */
const alias = /^external_[A-Za-z0-9_-]{1,100}\.(mp4|mkv)$/;
export function externalMedia(raw: string | undefined): ReadonlyMap<string, string> {
  const sources = new Map<string, string>();
  if (!raw?.trim()) return sources;
  const invalid = () => new Error('Invalid EXTERNAL_MEDIA_URLS configuration');
  if (raw.length > 128000) throw invalid();
  let data: unknown;
  try { data = JSON.parse(raw); } catch { throw invalid(); }
  if (!Array.isArray(data) || data.length > 100) throw invalid();
  const urls = new Set<string>();
  for (const entry of data) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).length !== 2 || !Object.hasOwn(entry, 'file') || !Object.hasOwn(entry, 'url')) throw invalid();
    const { file, url } = entry as Record<string, unknown>;
    if (typeof file !== 'string' || !alias.test(file) || sources.has(file) || typeof url !== 'string' || url.length > 2048 || /[\s\x00-\x1f\x7f\\]/.test(url)) throw invalid();
    let parsed: URL;
    try { parsed = new URL(url); } catch { throw invalid(); }
    const host = parsed.hostname;
    // Require a DNS name on default HTTPS port. This is not a DNS-rebinding or
    // redirect defense: only add CDN hosts controlled/trusted by the operator.
    if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password || parsed.search || parsed.hash || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) || /\.(?:local|localhost|internal|test|invalid|onion|lan|home|arpa)$/.test(host) || !/\.(?:mp4|mkv)$/i.test(parsed.pathname) || !parsed.pathname.toLowerCase().endsWith(file.slice(-4)) || parsed.href !== url || urls.has(parsed.href)) throw invalid();
    sources.set(file, parsed.href);
    urls.add(parsed.href);
  }
  return sources;
}
