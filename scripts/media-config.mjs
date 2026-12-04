
import {
  mkdirSync,
  realpathSync,
  readFileSync,
  writeFileSync
} from 'node:fs';

import { resolve, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export function config() {
  const env = process.env;

  const secret = env.MEDIA_SECRET || '';

  if (!/^[a-fA-F0-9]{64}$/.test(secret)) {
    throw Error('MEDIA_SECRET must be 64 hexadecimal characters');
  }

  const bind = env.MEDIA_BIND || '127.0.0.1';

  if (!['127.0.0.1', '0.0.0.0'].includes(bind)) {
    throw Error('Invalid MEDIA_BIND');
  }

  const port = Number(env.MEDIA_PORT || 8080);

  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw Error('Invalid MEDIA_PORT');
  }

  const mode = env.MEDIA_MODE || 'development';

  if (!['development', 'production'].includes(mode)) {
    throw Error('Invalid MEDIA_MODE');
  }

  if (mode === 'development' && bind !== '127.0.0.1') {
    throw Error('Development must use loopback');
  }

  const safe = p => {
    if (!/^\/[A-Za-z0-9_./-]+$/.test(p)) {
      throw Error('Unsupported configuration path');
    }

    const v = posix.normalize(p);

    if (v === '/') {
      throw Error('Root directory is not permitted');
    }

    return v.replace(/\/+$/, '');
  };

  const defaultRoot = process.platform === 'win32'
    ? '/tmp/watch-party'
    : root;

  const media = safe(
    env.MEDIA_DIR || posix.join(defaultRoot, 'media-dev/movies')
  );

  const run = safe(
    env.MEDIA_RUN_DIR || posix.join(defaultRoot, 'media-runtime')
  );

  if (
    media === run ||
    media.startsWith(run + '/') ||
    run.startsWith(media + '/')
  ) {
    throw Error('Media and runtime directories must be separate');
  }

  let tls = '';

  if (mode === 'production') {
    if (!env.MEDIA_TLS_CERT || !env.MEDIA_TLS_KEY) {
      throw Error('Production requires TLS certificate and key');
    }

    tls = `ssl_certificate "${safe(env.MEDIA_TLS_CERT)}"; ssl_certificate_key "${safe(env.MEDIA_TLS_KEY)}"; ssl_protocols TLSv1.2 TLSv1.3;`;
  }

  return {
    root,
    secret,
    bind,
    port,
    mode,
    media,
    run,
    tls
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.platform === 'win32') {
    throw Error('Generate Nginx configuration inside Linux or WSL.');
  }

  const c = config();

  mkdirSync(c.media, { recursive: true });

  mkdirSync(c.run, {
    recursive: true,
    mode: 0o700
  });

  if (
    realpathSync(c.media) !== c.media ||
    realpathSync(c.run) !== c.run
  ) {
    throw Error('Symlinked directory paths are not permitted');
  }

  let template = readFileSync(
    resolve(root, 'infrastructure/nginx/media.conf.template'),
    'utf8'
  );

  if (c.mode === 'production') {
    template = template.replace(
      'listen @BIND@:@PORT@;',
      'listen @BIND@:@PORT@ ssl;'
    );
  }

  const values = {
    RUN: c.run,
    BIND: c.bind,
    PORT: c.port,
    TLS: c.tls,
    SECURITY_HEADERS: c.mode === 'production'
      ? 'add_header Strict-Transport-Security "max-age=31536000" always;'
      : '',
    MEDIA: c.media,
    SECRET: c.secret
  };

  for (const [k, v] of Object.entries(values)) {
    template = template.replaceAll('@' + k + '@', String(v));
  }

  writeFileSync(
    resolve(c.run, 'nginx.conf'),
    template,
    {
      mode: 0o600,
      flag: 'wx'
    }
  );

  console.log(resolve(c.run, 'nginx.conf'));
}
