#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
for cmd in nginx ffmpeg node curl; do command -v "$cmd" >/dev/null || { echo "Install $cmd in Linux/WSL first." >&2; exit 1; }; done
[[ -f apps/server/.env ]] || { echo 'Run room:setup and sync:setup from Windows first.' >&2; exit 1; }
# Parse only known values; never source the environment file as shell code.
MEDIA_SECRET=$(sed -n 's/^MEDIA_SECRET=\([a-fA-F0-9]\{64\}\)\r\{0,1\}$/\1/p' apps/server/.env)
[[ "$MEDIA_SECRET" =~ ^[a-fA-F0-9]{64}$ ]] || { echo 'Missing or invalid media secret.' >&2; exit 1; }
tr -d '\r' < apps/server/.env | grep -Eq '^ROOM_MEDIA_FILES=demo\.mp4$' || { echo 'Expected demo.mp4 in the room catalog.' >&2; exit 1; }
MEDIA_PORT=$(sed -n 's/^MEDIA_PUBLIC_URL=http:\/\/127\.0\.0\.1:\([0-9][0-9]*\)\r\{0,1\}$/\1/p' apps/server/.env)
[[ "$MEDIA_PORT" =~ ^[0-9]{1,5}$ ]] && (( 10#$MEDIA_PORT >= 1024 && 10#$MEDIA_PORT <= 65535 )) || { echo 'Invalid local media port.' >&2; exit 1; }
export MEDIA_SECRET MEDIA_MODE=development MEDIA_BIND=127.0.0.1 MEDIA_PORT MEDIA_PUBLIC_URL="http://127.0.0.1:$MEDIA_PORT"
# Check the port before generating a fixture; never kill an existing listener.
if (echo >/dev/tcp/127.0.0.1/"$MEDIA_PORT") 2>/dev/null; then echo "Media port $MEDIA_PORT is occupied. Choose another port in the private server and agent media configuration." >&2; exit 1; fi
TMP=$(mktemp -d /tmp/wp-sync.XXXXXXXX)
export MEDIA_DIR="$TMP/movies" MEDIA_RUN_DIR="$TMP/run"
cleanup(){ if [[ -f "$MEDIA_RUN_DIR/nginx.pid" ]]; then nginx -s quit -c "$MEDIA_RUN_DIR/nginx.conf" -p "$MEDIA_RUN_DIR" >/dev/null 2>&1 || true; fi; rm -rf "$TMP"; }
trap cleanup EXIT
trap 'exit 0' INT TERM
chmod 755 "$TMP"
node scripts/media-config.mjs >/dev/null
chmod 755 "$MEDIA_RUN_DIR"
# A self-generated six-minute sample, not copyrighted film content.
ffmpeg -hide_banner -loglevel error -f lavfi -i testsrc2=size=320x180:rate=15 -f lavfi -i sine=frequency=440:sample_rate=44100 -t 360 -c:v libx264 -preset ultrafast -crf 28 -c:a aac -b:a 64k -movflags +faststart "$MEDIA_DIR/demo.mp4"
chmod 644 "$MEDIA_DIR/demo.mp4"
nginx -t -c "$MEDIA_RUN_DIR/nginx.conf" -p "$MEDIA_RUN_DIR"
nginx -c "$MEDIA_RUN_DIR/nginx.conf" -p "$MEDIA_RUN_DIR"
curl -fsS "$MEDIA_PUBLIC_URL/health" >/dev/null
printf 'Demo media running at %s (signed links only). Keep this terminal open. Ctrl+C stops it.\n' "$MEDIA_PUBLIC_URL"
while sleep 2; do [[ -f "$MEDIA_RUN_DIR/nginx.pid" ]] && kill -0 "$(cat "$MEDIA_RUN_DIR/nginx.pid")" || exit 1; done
