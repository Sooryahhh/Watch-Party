# Watch Party — Phase 1

Node 22+, npm workspaces, React/Vite/Tailwind, Express/Socket.IO and a reserved VLC agent. The media server, synchronization server and local VLC player are separate responsibilities. This milestone provides only foundation code, not a usable watch party yet.

## Start

From the repository root: `npm install`, then `npm run dev`. Open http://127.0.0.1:5173. The UI performs a real HTTP health check through the Vite proxy. API: http://127.0.0.1:4000/health. Both bind to loopback by default. Optional local configuration: copy each workspace's `.env.example` to `.env` in that workspace. Keep secrets out of Git and never put credentials in VITE variables.

## Verify

Run `npm run typecheck`, `npm test`, and `npm run build`. Run `npm run dev:agent` to verify the agent entry point (does not connect to VLC). With dev running, run `curl http://127.0.0.1:4000/health` and `curl http://127.0.0.1:5173/api/health`. Expected JSON: `{"status":"ok","service":"watch-party-server","phase":1}`. Visit the browser and confirm Backend: online. Stop the backend and reload to check offline status.

## Contracts

Shared types and draft Socket.IO event declarations live in packages/shared/src. No future-phase event handlers are registered; authentication, comprehensive event validation and authorization must precede enabling privileged events. Playback positions are seconds, timestamps milliseconds. The health endpoint is the only application API in this phase. Socket.IO is attached to the HTTP server but not used for playback. The development proxy is not a production deployment; a production reverse proxy must forward /api/health and /socket.io to the backend.

## Verification status

Dependency installation and runtime checks blocked in the generation environment by npm registry DNS failure (EAI_AGAIN). No lockfile generated; run npm install in a network-enabled environment and commit its lockfile after verification. Dependency versions are initial compatible-range selections, not verified latest releases. No Docker services, Nginx configuration, database or VLC control implemented: reserved for later milestones. Do not approve Phase 1 until runtime checks pass.

## Phase 2 — Nginx media delivery

This checkout extends the available Phase 1 source. Its historical Phase 1 verification note above refers to the original generation environment; the user reports Phase 1 verified in their own environment. No application source was modified.

### Requirements and local setup (Linux or WSL)

Node 22+, Nginx built with `--with-http_secure_link_module`, OpenSSL, curl; FFmpeg with libx264 for tests. Run as a dedicated unprivileged account. From repository root (use a path without spaces):

```bash
export MEDIA_SECRET=$(openssl rand -hex 32)
export MEDIA_DIR="$PWD/media-dev/movies"
export MEDIA_RUN_DIR="$PWD/media-runtime"
npm run media:config
ffmpeg -f lavfi -i testsrc2=size=320x240:rate=25 -t 30 -c:v libx264 -movflags +faststart "$MEDIA_DIR/test.mp4"
nginx -t -c "$MEDIA_RUN_DIR/nginx.conf" -p "$MEDIA_RUN_DIR"
nginx -c "$MEDIA_RUN_DIR/nginx.conf" -p "$MEDIA_RUN_DIR"
URL=$(node scripts/sign-media-url.mjs test.mp4 3600)
curl -I "$URL"
curl -v -H 'Range: bytes=0-1023' "$URL" -o /tmp/test-range.bin
nginx -s quit -c "$MEDIA_RUN_DIR/nginx.conf" -p "$MEDIA_RUN_DIR"
```

Keep the same secret for signing and serving. Configuration generation refuses to overwrite an existing file; after stopping Nginx, remove the generated config to regenerate it. `.env.media.example` documents variables; export them explicitly. Allowed file names consist of ASCII letters, numbers, underscore and hyphen followed by `.mp4` or `.mkv`. Only store content you are authorized to distribute.

### Production

Use a dedicated service account with read-only access to `/srv/watch-party/media/movies`, private writable runtime directory, and access to the TLS private key. Set `MEDIA_MODE=production`, `MEDIA_BIND=0.0.0.0`, `MEDIA_PORT=8443`, `MEDIA_DIR=/srv/watch-party/media/movies`, `MEDIA_RUN_DIR=/var/lib/watch-party-media`, `MEDIA_PUBLIC_URL=https://media.example.com:8443`, `MEDIA_TLS_CERT` and `MEDIA_TLS_KEY` to actual absolute certificate paths. Inject a randomly generated `MEDIA_SECRET` via a protected environment file or secret manager. Provision directories with suitable ownership; do not run as root. Use the same configuration/start commands above. Configure DNS, firewall, certificate renewal and a supervised service (Nginx `-g 'daemon off;'` for foreground supervision). Expose only the TLS media port. No admin endpoint is configured. Do not use development HTTP remotely. TLS configuration was not exercised here. Production service supervision, certificates and firewall must be provisioned by the operator.

### Authorization and limitations

Nginx secure_link uses its supported secret-suffixed MD5 digest, not HMAC. URLs are bearer capabilities, bound to one filename and expiry (1–86400 seconds); anyone possessing a valid URL can use it until expiry. Sign only from a trusted server or operator after authorization; no user/room authorization service exists yet. Tokens are not individually revocable; rotating the secret invalidates all URLs. Expiry is checked for new requests, not already-started transfers. Choose duration sufficient for playback and refresh before expiration. Do not log or publicly share URLs. Access logging is disabled and error logging suppressed in this minimal config to avoid token leakage; production needs redacted observability. Single-range requests supported; multipart range delivery is not guaranteed. Keep media immutable and only allow trusted operators to write storage; symlinks are denied but hard links must be controlled by filesystem permissions. No upload API. No transcoding. MKV codec compatibility depends on the player. No Phase 3 agent changes.

### Tests

`npm run test:media` starts an isolated Nginx using temporary storage and random secret, generates real MP4/MKV fixtures and verifies status, headers, byte integrity, traversal, symlinks, expiry, concurrent requests and FFmpeg seeking. Set `TEST_MEDIA_PORT` if 18080 is occupied. The test stops its Nginx instance and deletes fixtures. 28 checks passed in the generation environment (Nginx 1.26.3). VLC and Docker unavailable; real VLC playback on two physical clients and production TLS deployment remain unverified.

Manual VLC gate: deploy HTTPS on a reachable host, issue a signed URL with sufficient TTL, open VLC on two authorized computers (Media > Open Network Stream), paste the same URL, play both, seek to different timestamps, pause one and verify the other continues, resume and seek near the end. Record player versions, observed playback and any failures. This tests delivery only, not synchronization. Obtain approval before Phase 3.

## Reconstruction checkpoint (2026-12-04)

Recovered the older 28-check archive, not the missing approved 120-check source. Backend port restored to 4000; health supports /api/health and /health; Vite proxies Socket.IO; landing page shows actual realtime connectivity. Media adds a health endpoint, explicit unsigned-request rejection, HSTS for TLS configurations and ten HTTP regression checks. The old unsigned-response assertion was deliberately updated from 404 to 403. Twelve independent renderer validation tests are available via `node --test tests/media-config.test.mjs`.

Observed here: 38/38 real Nginx checks and 12/12 renderer checks. Original 120-check suite, production TLS deployment, real VLC, full workspace install/typecheck/build and audit are not verified. This is a reconstruction checkpoint, not an approved Phase 2 replacement. Phase 3 and beyond remain gated.

## Phase 3A — Local VLC controller checkpoint

This is an incremental checkpoint, not full Phase 3 approval. Based on the user's uploaded Windows source and lockfile. The new controller uses native Node fetch with loopback-only control, Basic authentication, timeout, disabled HTTP redirects, serialized operations and status verification. Returned status excludes media metadata. Signed media URL loading is implemented as a controller method; the interactive diagnostic intentionally does not accept URLs (avoid terminal history leakage). URL validation checks structure, origin and expiry, not the signature; Nginx authenticates the signature. VLC's own media redirect behavior is not controlled by the HTTP client. Use only an authorized, trusted media server. No buffering inference, subsecond timing, backend agent authentication, Socket.IO commands, automatic VLC launch, or reconnection loop is implemented yet.

### Windows diagnostic

Keep VLC running with its HTTP interface bound to 127.0.0.1:8081, and open an authorized local test clip at least 60 seconds long. In a CMD terminal in the repository root:

```cmd
npm ci
npm run build -w @watch/agent
set "VLC_PASSWORD=YOUR_LOCAL_PASSWORD"
npm run start -w @watch/agent
```

Enter `status`, `pause`, `resume`, `seek 30`, `stop`, `quit` at the `vlc>` prompt. The agent will show sanitized state, position in seconds, duration in seconds and rate. Do not share the password. Clear the environment variable afterwards with `set VLC_PASSWORD=`. The example config is informational; the diagnostic reads environment variables, not a .env file automatically. VLC executable discovery checks standard locations or VLC_BINARY; it does not launch VLC. The existing backend and web app remain unchanged.

### Verification

Run `npm run test:agent`, `npm test`, `npm run typecheck`, `npm run build`, and `npm audit`. This environment compiled the standalone agent with available local TypeScript/Node type definitions and ran 15 controller tests against a mock loopback HTTP service plus 12 media configuration checks (27/27). Full workspace dependency installation, npm audit, real VLC and signed-media playback were not rerun here. The uploaded lockfile is preserved; the existing ws override may still report an out-of-range dependency despite the user's audit passing. Backend integration remains pending. See verification/phase3a-tests.txt.

## Phase 3B — Authenticated backend-to-agent communication (local development)

This milestone adds a single-device, authenticated Socket.IO `/agent` namespace. The existing manual VLC diagnostic remains available when `AGENT_TOKEN` is unset. No new dependencies or dependency versions were introduced; the user's Windows lockfile is unchanged.

### Windows quick start

Extract this checkpoint into a new folder and use CMD at the root. Run `npm ci`, `npm run build`, and `npm run agent:setup`. Setup generates distinct random agent and operator credentials, creates `apps/server/.env` and `apps/vlc-agent/.env`, and never prints their values. It refuses to overwrite either file. If those files already exist, manually add matching `AGENT_TOKEN` values and `AGENT_DEVICE_ID=local-vlc` to both, and a different `OPERATOR_TOKEN` to the server only. Generate each token using `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` in a private terminal. Never publish `.env` files. On Windows, file mode 0600 does not replace filesystem ACLs: keep the project in a private folder and avoid sharing synced credentials.

1. Start VLC with its authenticated HTTP interface bound to `127.0.0.1:8081`, using your own local password. Open a test video that you may use. Verify the listener with `netstat -ano | findstr :8081`. Do not close VLC.
2. Terminal 1 (project root): `npm run dev`.
3. Terminal 2 (project root): `set "VLC_PASSWORD=YOUR_LOCAL_PASSWORD"` (replace with the actual password); `npm run start -w @watch/agent`. Expected: `Network agent mode; Ctrl+C to stop`, followed by `Backend agent registered`. This mode deliberately does not display the local `vlc>` prompt.
4. Terminal 3 (project root): `npm run agent:control -- status`, then `npm run agent:control -- pause`, `npm run agent:control -- resume`, `npm run agent:control -- seek 30`, and `npm run agent:control -- status`. Seek requires loaded media longer than 30 seconds. `stop` stops playback. The operator CLI reads the separate operator token from the server environment file without printing it. Use `npm run agent:control -- play "SIGNED_URL"` only for a valid signed link from the configured media origin and authorized media; this may expose that link in local shell history.
5. Stop/restart the backend and check that the running agent registers again. Stop/restart VLC with the same HTTP configuration and check the status recovers (automatic process launching is reserved for 3C).
6. Run `npm run typecheck`, `npm run build`, `npm test`, and `npm audit`.

### Design and security

The server authenticates a single configured device with a dedicated token and accepts commands only through a separate authenticated, loopback-only operator API. The API is disabled if both tokens are unset. The bootstrap server must bind to loopback; browser-origin requests to the operator API and agent namespace are rejected. The browser retains the original public health/connection indicators and cannot control VLC. A browser control panel, per-user identity and room/host permissions are deferred; the terminal CLI is the temporary control surface.

Commands carry a UUID, monotonically increasing sequence and expiration. The agent validates the envelope, rejects replayed/stale commands, serializes execution by allowing one in-flight operation, and returns a sanitized acknowledgement only after controller verification. The server also rejects overlapping requests. Sequence tracking resets on a fresh connection; there is no durable replay log. A brief status poll can cause a busy response: retry only after checking the current state. A timeout/disconnect does not necessarily mean that an operation failed; an already-issued VLC HTTP operation may still complete, so check status before retrying. No scheduled synchronization, clock-offset correction, room state or playback drift engine is included. Polling every two seconds reports selected VLC fields only; unknown playback states are not treated as reliable buffering detection. A disconnected VLC reports null status; it is not automatically restarted. Socket.IO reconnects after unexpected transport loss; credential rejection or explicit server disconnect requires corrective action/restart.

### Verification in generation environment

All four workspace TypeScript checks passed using a local extraction of JavaScript dependencies and type definitions from the supplied Windows archive; no clean npm install was possible in this environment. `node --test tests/*.test.mjs` passed 33/33, including real Socket.IO authentication, command acknowledgement, rejection, reporting, transport reconnection, and mocked VLC operations. The setup script was exercised for initial creation and refusal to overwrite existing files. Logs are included in `verification/phase3b-tests.txt` and `verification/phase3b-typecheck.txt`. No real VLC playback, fresh dependency audit, or Vite production bundle was executed for this checkpoint here. Windows end-to-end and signed network-media tests remain required. Phase 3C and all later milestones are not started.

## Phase 3C — managed VLC startup and recovery

Fresh Windows checkpoint: extract separately, run `npm ci`, `npm run build`, and `npm run agent:setup` from the root. Setup generates independent random agent, operator and VLC passwords and enables `VLC_AUTO_LAUNCH=1` in the agent's ignored `.env`. Close any existing VLC instances normally before starting. Use fresh CMD terminals (do not carry over the old `VLC_PASSWORD` environment variable, which overrides dotenv). Terminal 1: `npm run dev`. Terminal 2: `npm run start -w @watch/agent`. Terminal 3: `npm run agent:control -- status`. No manual VLC launch is needed. Open an authorized test video inside the launched VLC. Use the previous pause/resume/seek/stop commands. A null status with connected:true means the backend connection is active but VLC is not currently reporting usable state.

The supervisor checks the authenticated loopback API, launches VLC only if the configured port is free, and restarts an exited managed child with bounded jittered exponential backoff. It never kills a pre-existing VLC process or interrupts an alive managed process merely because the API temporarily fails. A player that stays alive but fails to provide an API requires manual investigation/closing; the supervisor reports this after 15 seconds. Ctrl+C shuts down the agent and requests termination of its own child, not an external player. Closing the managed VLC while the agent is active intentionally triggers a relaunch; stop the agent first to quit. Recovery does not restore the previous movie, position or room state. Backend reconnection remains handled by Socket.IO. No Phase 4 functionality is added.

If detection fails, set `VLC_BINARY` to the absolute executable path in `apps/vlc-agent/.env`. Standard Windows 32/64-bit paths, `/usr/bin/vlc`, and the macOS application bundle are searched. For manual operation set `VLC_AUTO_LAUNCH=0` and supply the matching password. Existing .env files are never overwritten by setup. A fresh archive has no real credentials. The VLC 3 HTTP password is passed in the process command line and can be visible to local process-inspection tools; it is a local development password, not a backend credential. On Windows restrict access to the ignored .env files using local NTFS permissions and avoid syncing secrets to OneDrive. Verify actual binding via `netstat -ano | findstr :8081` (only 127.0.0.1 should listen); the agent requests loopback binding but cannot guarantee the player obeys it. Do not accept firewall exposure. No production hardening claim is made.

### Phase 3C verification

42/42 automated tests pass, including nine new supervisor tests (simulated child lifecycle and a real loopback TCP occupancy test). All workspace TypeScript checks pass. The production build compiles shared/server/agent and web TypeScript but fails invoking Vite in this Linux environment with copied Windows dependencies. VLC is not installed here, so automatic launch, restart, actual binding and process cleanup must be verified on Windows. Fresh dependency audit and signed network media playback remain outstanding. See verification/phase3c-*.txt. Previous verification files are historical. Keep the original ZIP and lockfile intact until these checks pass.

## Phase 4 — Local private-room development preview

**New setup:** extract into a fresh directory on Windows, close previous backend/agent/VLC processes, then run `npm ci`, `npm run build`, `npm run room:setup`, `npm run dev`. Open http://127.0.0.1:5173. Register a username (3–32 ASCII letters/digits/underscore/hyphen) and password (12–128 characters), create a room, and generate device credentials in the browser. Copy the generated CMD commands into a fresh terminal in the project root. The agent reads its generated local VLC password and launches VLC. Open an authorized local test video in VLC and use host controls. A second browser profile can register a different account and join using the invitation code; only hosts can issue commands. For two agents on one PC, use separate VLC instances, different VLC ports, and distinct agent environments; not verified here. The setup is deliberately loopback-only, so invitation links work on this PC only. Cross-machine deployment and TLS are not enabled.

The Phase 3 bootstrap API remains available only when its distinct tokens are explicitly configured. `room:setup` does not enable it. Stop old agents before generating a new credential, because revocation disconnects the old agent but does not stop its local player. Credentials are shown once in the browser; never share them. Agent pairing is revoked when a new device credential is generated, not when browser logout occurs. One device and one room per account, 20 members per room. Accounts, sessions, devices and rooms are stored in process memory and disappear when backend restarts; PostgreSQL and persistent sessions are future work. Host transfers to the next remaining member on explicit leave. Closing the browser does not leave the room. Room status polls every two seconds. Playback commands fan out to currently connected room agents, not synchronized execution; late join/reconnect does not restore media or playback position, and a partial load may leave different media across devices. Use the load control again when appropriate. No browser video stream, chat, or production claims.

### Optional authorized media catalog

Run the existing Nginx setup on Linux/WSL. In `apps/server/.env`, set `ROOM_MEDIA_FILES=test.mp4` (comma separated exact safe filenames), `MEDIA_SECRET` to the same 64-hex signing secret used by Nginx, and `MEDIA_PUBLIC_URL=http://127.0.0.1:8080` for the local test server. Agent `MEDIA_ORIGIN` must match. Restarting the backend clears the preview accounts and pairings; create them again. The host can load catalog items; backend creates four-hour signed bearer URLs matching the original Nginx signer. URLs are sent only to authenticated agents, not displayed in browser responses. Only use media you are authorized to distribute. URLs are not revocable individually and may expire during long sessions. Real signed VLC network playback remains unverified. Do not expose this development service to the internet.

### Verification

46 automated tests passed (42 existing + 4 new room tests). Room tests exercise real Express HTTP and Socket.IO, account/session handling, membership, host transfer, command isolation, signing and credential revocation; playback mocked. TypeScript passes all workspaces. Shared/backend/agent build passed. Frontend typecheck passed; full Vite bundle failed here because the available Windows dependency install has a non-executable Vite shim on Linux. Run `npm run build`, `npm test`, `npm audit` on Windows. Audit was not rerun here. Browser visual and actual Windows room-agent integration not verified. Phase 3C cleanup and Phase 2 network VLC checks remain open. No Phase 5 implementation.

## Phase 5 — experimental synchronized playback

This checkpoint preserves Phase 4 login, room membership, device pairing and host-only commands. No new dependency packages were added. Phase 6 is not implemented.

### Quick start (Windows + WSL)

1. Extract into a fresh directory. Close all older Watch Party terminals and VLC windows. In CMD at the new project root, run `npm ci`, `npm run build`, `npm run room:setup`, then `npm run sync:setup`. The last command configures the shared signed-media secret and demo catalog in the private `.env` files (which must never be shared). It backs up both private configurations first. For a free alternate media port, use `npm run sync:setup -- 18081` **instead** of the default command, not after it. If configuration already exists, preserve it and edit the two private media origins consistently rather than rerunning setup.
2. Media delivery still uses Nginx, not a central VLC process. A Linux or WSL environment needs Nginx (secure_link module), FFmpeg (libx264 and AAC), curl, and Node.js (Node 22 recommended; the standalone config renderer uses built-in APIs). From CMD in the project root run `wsl bash scripts/demo-media.sh`, or in a WSL shell at the mounted project directory run `bash scripts/demo-media.sh`. It creates a synthetic six-minute sample with test video and a sine tone in a private temporary directory, starts loopback-only Nginx on the configured media port, and cleans up the temporary directory and its own Nginx on exit. Keep the terminal open. If WSL is unavailable, install/configure it first or use a Linux Nginx host with an appropriately configured HTTPS media origin. WSL-to-Windows localhost forwarding must work. Test from Windows with `curl.exe http://127.0.0.1:8080/health` (substitute your media port); expected `ok`. Never expose the development HTTP server publicly. If the port is occupied, stop only your own previous media server or configure a different free port in both `.env` files. Do not kill unknown listeners.
3. Start `npm run dev` in another Windows CMD, visit `http://127.0.0.1:5173`, register/log in, create a room, generate device credentials. Paste the commands into a third Windows CMD in the project root. VLC opens automatically; do not manually open a video for the sync test. Select `demo.mp4` and press Load as host. The player should independently stream the signed URL from Nginx. Use pause/resume, seek 120, and stop; allow the scheduled action to take effect. The room reference and each player's sync state/RTT/estimated drift appear on the website. A scheduled response is acceptance of a timeline update, not proof that every VLC executed it.
4. Test late join in an incognito account. Join with the invitation code, generate its own credentials, and run those commands in a new CMD at the same project root. BEFORE the generated start command, set `VLC_PORT=8082` in that CMD (e.g. `set "VLC_PORT=8082"`) to avoid the first player's loopback listener. Both agents need distinct account/device credentials. Their VLC instances share a machine, which may introduce config/audio/resource contention; this is not proof of internet or two-computer operation. Separate machines require secure remote backend and media hosting (not enabled in this development checkpoint). Try a pause, resume, seek, and terminate only the second managed VLC instance to test independent recovery. Do not restart the backend mid-test: account/room/device state is in memory.
5. Run `npm run typecheck`, `npm run build`, `npm test`, `npm audit` locally. The media script is separate; use Linux/WSL for `npm run test:media`.

### Synchronization protocol and decisions

- Selected, hosted catalog media is required for synchronization. Existing manually loaded local videos remain a legacy direct-control mode (no shared identity or automatic drift correction). Older agents receive legacy commands and are labeled as legacy; update all agents before synchronization testing.
- The server stores a versioned authoritative room timeline: room ID, media filename, state, anchor position, effective server timestamp. The monotonic server clock is mapped to an epoch. A playing reference advances from its anchor; a paused reference does not. A new host action is scheduled 1.6 seconds ahead; concurrent transitions during that interval are rejected. A host can select media before players connect. Individual device reports never overwrite the timeline.
- Room-capable agents poll authenticated `sync:pull` every 750 ms when idle, sample midpoint round-trip offset using their monotonic clock, keep the median offset of up to three low-RTT recent samples, reject RTTs above 1 second, and recheck membership/state after a scheduled wait. Versioned `sync:report` combines status and metric in one packet; reports are filtered by current room/revision. The browser polls room status every two seconds and never receives signed URLs from the sync protocol.
- VLC's playlist ID and local playlist URI are checked against the chosen media origin/path. The selected URL is signed for the catalog file; the agent loads only validated URLs. No raw playlist metadata or tokens are reported. Fractional `position * duration` is used only when consistent with whole-second time. The controller verifies rate changes through VLC's `rate` command.
- Initial correction policy: absolute drift below 0.75 s normally leaves the rate at 1x; 0.75–2.5 s uses 0.95x or 1.05x; 2.5 s or more seeks to the estimated target, with a 4 s cooldown for periodic hard seeks. New timeline revisions and paused positions may seek at smaller drift. VLC seek granularity is whole seconds; actual latency and seek precision depend on VLC and the media. Drift shown is the estimated pre-correction difference, not a measured audiovisual frame alignment.
- A player that loads late or restarts independently loads the signed media, catches up, and follows the room state. Failures have bounded backoff. An unchanged playing sample for 3–8 s is treated as suspected buffering and correction is deferred; after that, normal recovery is attempted. A buffering player never modifies or pauses the room timeline. The server does not yet have authoritative media duration metadata, so end-of-media is handled locally; the room reference can continue past the end. Replaying from the start or selecting media again resets the timeline. On leaving the room the agent attempts to stop only matching sync-managed media.
- State changes are scheduled, but media loading is not a prebuffered barrier; different startup delays remain possible. No claim of frame-perfect or 100–200 ms synchronization is made. Long VLC calls may delay convergence; an operation already in flight cannot be canceled. Backend disconnect prevents new actions but does not automatically stop playback. Signed media URLs remain bearer capabilities (4-hour validity inherited from Phase 4), and VLC may retain them in history. Authentication/device/room state is in-memory; restart requires re-registration. Local development only, no WAN or production claims.
- Sources for VLC API compatibility: VideoLAN VLC 3.0 HTTP implementation https://github.com/videolan/vlc-3.0/blob/master/share/lua/intf/modules/httprequests.lua and HTTP request documentation https://github.com/videolan/vlc/blob/master/share/lua/http/requests/README.txt.

### Verification in this checkpoint

- `npm test`: 60 passing, 0 failed (46 preserved tests + 14 new tests). Includes real Socket.IO connections with simulated VLC players, clock offset, timeline transitions, late joining, host permission enforcement, outsider isolation, versioned reports, crash recovery, suspected buffering, end of media, VLC playlist/rate mock HTTP verification.
- `npm run typecheck`: all workspaces passed. Server/shared/agent TypeScript builds passed. Frontend typecheck passed; full Vite production bundle failed due to the Windows-only node_modules from the previous source checkpoint (Vite launcher permission/platform mismatch); use fresh `npm ci` on Windows.
- `npm run test:media`: 38/38 real Nginx checks passed. Demo setup and launcher tested on alternative local port 18081: signed range returned 206 and unsigned request returned 403. Default port 8080 was occupied in this test environment. No real VLC executable was available in this environment, so actual synchronized network-media playback, rate correction accuracy, two VLC instances, WSL localhost forwarding, fresh npm audit, and WAN testing are outstanding. No production-readiness claim.
- See `verification/phase5-*.txt` for actual logs. Phase 5 acceptance remains open pending Windows integration. Stop before Phase 6.

## Phase 6 — room chat, presence, reactions and experimental voice lounge

This checkpoint extends the Phase 5 source, without changing the VLC agent, timeline, playback authorization, Nginx configuration, package manifests or lockfile. Phase 5 local Windows dual-player streaming was demonstrated by the user (one screenshot showing one 15 FPS frame of difference); this is not a WAN benchmark. Prior phase notes above are historical.

### Start on Windows

Close the old backend, agents and WSL demo-media terminal. Extract Phase 6 to a new folder; run `npm ci`, `npm run build`, `npm run room:setup`, `npm run sync:setup` once in a fresh CMD at the root. Start `wsl bash scripts/demo-media.sh` in one terminal and leave it running. In another terminal start `npm run dev`. Open `http://127.0.0.1:5173` in Chrome; sign up, create a room, and join from a second account in Incognito. The room sidebar includes live chat, presence, emoji reactions and the voice lounge. Chat and voice can be tested without VLC or Nginx running. To test playback as well, pair each user's VLC agent with the website's generated commands; before starting the second agent, set `VLC_PORT=8082` and a different private VLC password in that second CMD. Load `demo.mp4` as host and use the existing controls.

### Social acceptance checklist

- Send a message in each browser. The other browser should receive it without refreshing. Reload one window and confirm recent history appears. Type for a few seconds and check the other browser's typing indicator; it expires automatically. Click a reaction and check the other browser. Close one browser and check presence changes. Do not mistake browser presence for VLC readiness.
- Join voice in both browsers and grant microphone permission when asked. Check that both users appear in the voice lounge and the remote peer reaches `connected`. Use headphones, especially when two sessions share the same computer. Speak and confirm actual received audio on each side. If autoplay is blocked, press Enable audio. Mute disables outgoing audio tracks; deafen mutes incoming audio only. Leave voice, leave the room, sign out, or close the tab; microphone capture and peer connections should end. Rejoin explicitly after a social disconnect; no automatic microphone activation. Two separate devices on a secure deployment are needed for a meaningful real-world voice test.
- Check that chat remains usable while playback is synchronized, and that a non-host still cannot issue playback commands. Run `npm run typecheck`, `npm run build`, `npm test`, `npm audit` on Windows. Run the media suite in Linux/WSL if desired.

### Design and limits

- Dedicated `/social` Socket.IO namespace authenticates the existing HttpOnly session cookie and approved browser origin, checks room membership at handshake and on every event, and disconnects revoked sessions and departed members. No browser access to VLC passwords, signed media URLs or agent credentials was added. Server assigns chat identity, IDs and timestamps. Messages are plain text rendered by React (no HTML rendering); bounded to 500 characters and last 100 events per room, with per-connection rate limits. Reactions are transient, typing expires after a short interval; presence is based on authenticated browser sockets and remains separate from device status. Multiple tabs for one account count as one browser presence. System messages describe social connection arrival/departure, not persistent room membership changes.
- Voice is experimental browser-to-browser WebRTC audio mesh, limited to six opted-in peers and one voice connection per account. Signaling is restricted to opted-in sockets in the same room; SDP and ICE messages are validated and bounded. Microphone is requested only after pressing Join voice, capture is stopped on leaving/disconnect, and no audio recording or central audio relay is implemented. No external STUN/TURN servers are configured; direct connections may fail outside localhost or a suitable LAN, and peer networking can reveal IP information. HTTPS and a properly configured TURN service will be needed for reliable remote voice. Mute/deafen are local controls, not server-enforced moderation. Voice is not a guarantee of lip-sync with VLC playback. No automatic voice rejoin. Browser microphone/audio and full frontend rendering were not verified here.
- Accounts, chat history, rooms and sessions remain in memory. Server restart clears them. This is not a publicly deployed service; the backend remains loopback-only. No Phase 7 persistence/deployment changes were made.

### Verification performed

`npm test`: 67 passed, 0 failed (60 original tests + 7 new social integration tests). The new tests use real Express and Socket.IO connections for access control, chat validation/history, room isolation, reactions/typing/presence, voice signaling opt-in and isolation, session/membership revocation and the voice participant cap. They do not exercise actual WebRTC audio. `npm run typecheck`: all four workspaces passed. `npm run test:media`: 38 checks passed against real Nginx. Shared/server/agent builds succeeded; frontend production build blocked by unavailable Linux Rollup binary. A fresh npm install and audit were attempted but not successful in this environment; audit registry DNS lookup failed. Existing archived Windows dependencies were used for tests and are excluded from the ZIP. See `verification/phase6-*.txt` for logs. The original package lockfile is unchanged. Windows production build, browser social integration and a fresh audit are required before Phase 6 acceptance. No production readiness or remote voice compatibility is claimed.

## Phase 7A — PostgreSQL persistence checkpoint

This release incorporates the locally approved SocialPanel.tsx fix. The existing Phase 6 lockfile is retained as a baseline, but the server manifest now adds `pg`. The registry is unavailable in the build environment, so **run `npm install` (not `npm ci`) once to update the lockfile**, then retain that updated lockfile. `npm audit` and a Windows production build are required before approval.

### Local Windows + WSL setup

1. Stop older Watch Party processes, extract this release into a new folder, and open Windows CMD there. Run `npm install`, `npm run build`, `npm run room:setup`, `npm run sync:setup`.
2. In Ubuntu WSL run `sudo apt update`, `sudo apt install -y postgresql`, `sudo service postgresql start`, `sudo -u postgres psql`.
3. At the PostgreSQL prompt run `CREATE ROLE watchparty LOGIN;`, then `\password watchparty` and enter a strong unique password (a random hexadecimal password avoids URI-escaping issues), then `CREATE DATABASE watchparty OWNER watchparty;`, then `\q`. If the role/database already exist, reuse them rather than dropping them. Keep PostgreSQL on loopback; do not open 5432 to the internet.
4. From Windows CMD run `notepad apps\server\.env`. Append `DATABASE_URL=postgresql://watchparty:YOUR_PASSWORD@127.0.0.1:5432/watchparty` and `REQUIRE_DATABASE=true` on separate lines. Replace YOUR_PASSWORD with your private password; URL-encode special characters if used. Never share this file. If Windows cannot reach WSL PostgreSQL, check service status and WSL localhost forwarding; do not disable authentication or expose it publicly.
5. Start the backend with `npm run dev`. It must print `PostgreSQL storage enabled` before accepting requests. It will create the versioned `watch_party` schema in this dedicated database. Missing database configuration or an unavailable configured database prevents startup; it does not fall back to memory. Without DATABASE_URL and REQUIRE_DATABASE=true, the legacy memory-only development mode is still available.
6. Visit `http://127.0.0.1:5173`, register two accounts, create/join a room, send messages and pair a device. Stop/restart only the backend. Verify the same account, room, membership, invitation, messages and device credentials still work. Sessions expire after 12 hours as before. No need to recreate accounts after a normal restart in database mode. Phase 6 memory-only data is not migrated automatically.
7. Run `npm run typecheck`, `npm run build`, `npm test`, `npm audit`. Use the existing WSL demo-media instructions to test signed playback; reload media after restarting the backend.

### What is persisted and what is not

Relational tables in the `watch_party` schema store users (scrypt salt/hash, never plaintext password), sessions (hash and expiry), rooms (including invitation code and selected media), membership, device token hashes, recent chat messages (last 100 per room), and configured catalogue filenames. The configured media catalogue remains authoritative; this release mirrors filenames, not video bytes or duration metadata. Empty rooms and their chat history are removed as before. System presence notices, typing, reactions, voice state, live positions, sync metrics, and the authoritative playback timeline remain transient. On restart the room is restored without an active timeline; the host must load the media again. Signed URLs and raw session/device tokens are not persisted. Back up the database privately (it contains account hashes, room codes and chat). Never commit .env files or database dumps.

This is a single-server, bounded development implementation: an advisory lock prevents two backend writers sharing the database, and parameterized transactions reconcile bounded relational tables from FIFO snapshots. Durable mutation responses and chat broadcasts wait for successful writes; the server stops if a database write fails. In-memory reads can observe a pending mutation before its commit, so this is not a general multi-writer or fully isolated transaction architecture. The production refactor should use targeted repository operations, connection pooling and Redis for live state. Do not use external database writers while the backend is running. No production TLS/database backup automation is configured. No schema upgrades beyond version 1 are supported.

### Real database integration test (optional, required for Phase 7A approval)

Use a **new, empty dedicated test database**, not the application database. In WSL `sudo -u postgres psql`, run `CREATE DATABASE watchparty_test OWNER watchparty;` and `\q`. In Windows CMD set `TEST_DATABASE_URL=postgresql://watchparty:YOUR_PASSWORD@127.0.0.1:5432/watchparty_test` (use `set "TEST_DATABASE_URL=..."`), then run `npm test`. The test checks a genuine PostgreSQL round trip, exclusive writer lock, restart persistence, account/device/session authentication, chat history and host transfer. It intentionally rejects a nonempty test database; use a new test database for each rerun. Clear the variable afterwards with `set "TEST_DATABASE_URL="`. Without it the real database test is explicitly skipped. The four new storage-adapter tests do not prove actual PostgreSQL compatibility.

## Cloud-hosting checkpoint

See [docs/CLOUD-DEPLOYMENT.md](docs/CLOUD-DEPLOYMENT.md) for the Render + Neon + private Cloudflare R2 setup. It uses the same-origin hosted frontend/API, configurable public player endpoints, and a standalone local VLC setup command (`npm run cloud:agent`). The local development path remains available. This checkpoint is not publicly deployed; real cloud integration and production security approval remain pending. Run `npm install` once before committing the lockfile because the PostgreSQL dependency was added in Phase 7A while npm registry access was unavailable.
