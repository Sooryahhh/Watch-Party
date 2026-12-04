# Phase 7 — Cloud deployment checkpoint (private beta)

This is not a live deployment or production approval. The design uses a single Render web service to serve the compiled React site, Express API and Socket.IO at the same HTTPS origin. This preserves session cookies and eliminates cross-origin login problems. A direct Neon PostgreSQL connection stores accounts, rooms, device hashes, and chat; Cloudflare R2 serves private media directly to VLC. The host laptop can be off. No local Nginx, WSL or local backend is required for the hosted path. The local development path remains available.

## 1. Prepare the repository

Extract the archive in a new directory on Windows and use CMD from the `watch-party` root. Node 22 LTS is required. Phase 7A introduced `pg` without being able to regenerate the lockfile in the offline generation environment. Run:

```
npm install
npm run typecheck
npm run build
npm test
npm audit
```

Do not publish if the build or tests fail, or if security advisories remain unresolved. Preserve the updated `package-lock.json`. No actual `.env`, tokens, private video files, or node_modules should be committed. Create a **private** empty GitHub repository, then use:

```
git init
git add .
git status --short
git commit -m "Cloud deployment checkpoint"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/watch-party.git
git push -u origin main
```

Replace the example remote with the repository's real URL. Review staged files before committing. Use GitHub's normal sign-in; never put a token into the remote URL.

## 2. Create Neon PostgreSQL

Visit https://console.neon.tech/ and create a new project. Choose a region near the Render service. From Connect choose a **direct, non-pooled connection**, not the `-pooler` endpoint. Copy the connection string privately into Render's `DATABASE_URL` setting. Replace `sslmode=require` with `sslmode=verify-full` (preserve other parameters); require certificate and hostname verification. Do not paste credentials into chat or commit them. The single-writer adapter holds a session advisory lock, so transaction-pooling endpoints are not supported. The service initializes its schema automatically. Do not connect a second writer to the same database.

A distinct empty database must be used for `TEST_DATABASE_URL` when running the real PostgreSQL test (`npm test`); never point that test at the live database. Confirm persisted data after a hosted backend restart before approval.

## 3. Create R2 media storage

Visit https://dash.cloudflare.com/ and enable R2 (billing setup may be required). Make a Standard storage bucket named `watch-party-media`. Keep public access disabled, including r2.dev URLs. Upload only material you own or have permission to distribute. For the first test upload the supplied `demo.mp4` into a folder `movies`, so its object key is exactly `movies/demo.mp4`. The test clip is generated synthetic material. Set video/mp4 as the object's Content-Type if necessary. Use the dashboard to create an Object Read Only S3 API token scoped to this bucket. Record the S3 Access Key ID, Secret Access Key and API endpoint in the Render environment dashboard. They are not your general Cloudflare API token.

The S3 API endpoint should look like `https://YOUR_32_HEX_ACCOUNT_ID.r2.cloudflarestorage.com` (standard global endpoint only; no custom/region-specific domains in this implementation). The bucket remains private. The backend creates four-hour presigned GET URLs; VLC pulls original video data directly from R2. Signed URLs are bearer capabilities; anyone who obtains a valid URL can use it until expiry. The client validates origin, key shape and expiry; R2 verifies signatures. This has only been tested with local signing vectors, not live R2. VLC GET and ranged GET compatibility must be verified; if VLC requires signed HEAD support a separate media gateway may be needed. No browser upload UI is added in this checkpoint; use the provider dashboard for uploads.

## 4. Deploy on Render

Visit https://dashboard.render.com/. Choose New > Blueprint, connect the private GitHub repository, choose `main`, and use the included `render.yaml`. It configures a single free web service with manual deploys. Fill in the requested values (only in the Render dashboard):

| Variable | Value |
| --- | --- |
| DATABASE_URL | Direct Neon URL with sslmode=verify-full |
| MEDIA_PUBLIC_URL | R2 account S3 API endpoint (no bucket or slash path) |
| R2_BUCKET | watch-party-media |
| R2_ACCESS_KEY_ID | Scoped object-read S3 access key |
| R2_SECRET_ACCESS_KEY | Scoped object-read S3 secret |
| ROOM_MEDIA_FILES | demo.mp4 |

The manifest sets DEPLOY_MODE=cloud, REQUIRE_DATABASE=true, COOKIE_SECURE=true and MEDIA_PROVIDER=r2. The backend uses Render's RENDER_EXTERNAL_URL as WEB_ORIGIN and its PORT variable. Do not override them with localhost. If using a custom domain later set WEB_ORIGIN to the exact https origin. Don't add development bootstrap tokens. If using manual Web Service creation instead of Blueprint, root directory is the repository root, runtime Node, build `npm ci --include=dev && npm run cloud:build`, start `npm run cloud:start`, health `/health`, environment as above. Do not use a separate Vercel frontend in this checkpoint.

Once Render reports a healthy service, open the actual HTTPS URL assigned by Render. Confirm `/health` responds and the website loads. Check login, room creation, chat and account persistence; no local npm dev server is needed. Free Render spins down after inactivity and can restart; use an always-on paid service for predictable availability. R2, Neon and Render limits may incur charges. Check provider quotas/billing before sharing broadly.

## 5. Pair each Windows player

Each participant extracts the source to their own computer, installs VLC, and runs once in the project root:

```
npm ci
npm run build -w @watch/shared
npm run build -w @watch/agent
npm run cloud:agent
```

This creates only a private local VLC configuration with a fresh random password. No cloud secrets, database URL or R2 credentials belong on a participant's computer. Visit the hosted HTTPS site, sign in, join the room, generate device credentials and copy the displayed CMD commands. They include the public SERVER_URL and MEDIA_ORIGIN, followed by AGENT_MODE, AGENT_DEVICE_ID and AGENT_TOKEN. Run them in the same CMD terminal. The agent launches local VLC, which stays on loopback port 8081. No inbound firewall exception or port forwarding is needed. Close the credential display and never share agent tokens. Use headphones for voice; TURN/STUN infrastructure is not yet configured, so remote peer-to-peer voice may fail.

## Acceptance gate

- Full Windows build, typecheck, tests and dependency audit with newly resolved lockfile.
- Real PostgreSQL test against a fresh separate database, then hosted restart persistence (accounts, rooms, chat, devices).
- Private R2 object: unsigned GET rejected, signed GET and Range GET successful; VLC playback and seek verified.
- Two computers on different networks: join, playback control, drift correction, disconnect/rejoin. Measure repeated drift samples, not a single screenshot.
- Turn off the original development laptop; a different participant still accesses the site, logs in and streams the hosted media.
- Validate production hardening, usage limits, backups and provider billing settings before wider release.

Limitations: single writer; Redis not implemented; timeline/presence lost on restart; Render rolling deployment may conflict with the advisory lock and require stopping old service before starting new; voice TURN/STUN absent; public registration remains bounded but not fully abuse-hardened; production deployment and fresh dependency audit not run in generation environment. Use only as a small controlled prototype, not general public production. The source does not create accounts or deploy to providers automatically.
