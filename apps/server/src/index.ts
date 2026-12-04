
import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { serverConfig, webRoot } from './cloud.js';
import { openPostgres } from './database/postgres.js';
import { installRooms } from './rooms/service.js';
import { installAgent } from './websocket/agent.js';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  HealthResponse
} from '@watch/shared';

const env = serverConfig(process.env);
const staticRoot = env.cloud ? webRoot() : undefined;
const app = express();

app.disable('x-powered-by');

if (env.cloud) {
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Strict-Transport-Security': 'max-age=31536000'
    });

    next();
  });
}

app.get(['/health', '/api/health'], (_req, res) => {
  const body: HealthResponse = {
    status: 'ok',
    service: 'watch-party-server',
    phase: 1
  };

  res.set('Cache-Control', 'no-store').json(body);
});

const http = createServer(app);

const origins = new Set([
  env.origin,
  ...(env.origin === 'http://127.0.0.1:5173'
    ? ['http://localhost:5173']
    : [])
]);

const io = new Server<
  ClientToServerEvents,
  ServerToClientEvents
>(http, {
  cors: {
    origin: [...origins]
  },
  allowRequest: (req, cb) =>
    cb(
      null,
      !req.headers.origin ||
      origins.has(req.headers.origin)
    )
});

app.use(express.json({ limit: '4kb' }));

installAgent(app, io, process.env);

const databaseUrl = process.env.DATABASE_URL;

let closing = false;

function storageFailed() {
  if (closing) return;

  closing = true;

  console.error(
    'Database unavailable; stopping to prevent divergent state.'
  );

  process.exit(1);
}

if (
  process.env.REQUIRE_DATABASE === 'true' &&
  !databaseUrl
) {
  console.error('DATABASE_URL required');
  process.exit(1);
}

// PostgreSQL startup diagnostics

const database = databaseUrl
  ? await openPostgres(
      databaseUrl,
      storageFailed
    ).catch((error: unknown) => {
      const e =
        typeof error === 'object' && error !== null
          ? error as {
              code?: string;
              message?: string;
            }
          : {};

      const lockConflict =
        e.message ===
        'Database already has a Watch Party writer';

      const code =
        typeof e.code === 'string' &&
        /^[A-Z0-9_]{1,32}$/.test(e.code)
          ? e.code
          : 'UNKNOWN';

      console.error('PostgreSQL startup failed', {
        code,
        lockConflict
      });

      if (lockConflict) {
        console.error(
          'Another Watch Party instance holds the database writer lock.'
        );
      }

      process.exit(1);
    })
  : undefined;

const rooms = installRooms(
  app,
  io,
  process.env,
  origins,
  database
    ? {
        initial: database.initial,
        store: database,
        onFailure: storageFailed
      }
    : undefined
);

if (staticRoot) {
  app.use('/api', (_req, res) =>
    res.sendStatus(404)
  );

  app.use(
    express.static(staticRoot, {
      index: 'index.html',
      dotfiles: 'deny',
      setHeaders(res, path) {
        if (path.endsWith('index.html')) {
          res.set('Cache-Control', 'no-store');
        }
      }
    })
  );
}

if (database) {
  await rooms.checkpoint();

  console.log('PostgreSQL storage enabled');
} else {
  console.log(
    'Development memory storage enabled; data will reset on restart'
  );
}

app.use((
  _error: unknown,
  _req: express.Request,
  res: express.Response,
  _next: express.NextFunction
) => {
  if (!res.headersSent) {
    res.status(500).json({
      error: 'Request failed'
    });
  }
});

http.on('error', (error) => {
  console.error(error);
  process.exitCode = 1;
});

http.listen(env.port, env.host, () => {
  console.log(
    `API listening on http://${env.host}:${env.port}`
  );
});

function shutdown() {
  if (closing) return;

  closing = true;

  io.close(() => {
    void rooms.drain()
      .then(() => database?.close())
      .catch(() => {
        process.exitCode = 1;
      });

    if (http.listening) {
      http.close();
    }
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
