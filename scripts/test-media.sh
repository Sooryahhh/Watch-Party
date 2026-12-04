#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
export MEDIA_DIR="$tmp/movies" MEDIA_RUN_DIR="$tmp/run" MEDIA_SECRET=$(openssl rand -hex 32) MEDIA_MODE=development MEDIA_BIND=127.0.0.1 MEDIA_PORT=${TEST_MEDIA_PORT:-18080}
export MEDIA_PUBLIC_URL="http://127.0.0.1:$MEDIA_PORT"
cleanup(){ if [[ -f "$MEDIA_RUN_DIR/nginx.pid" ]]; then nginx -s quit -c "$MEDIA_RUN_DIR/nginx.conf" -p "$MEDIA_RUN_DIR"; fi; rm -rf "$tmp"; }
trap cleanup EXIT
# nginx master is root in some CI environments; workers need read/traverse permission.
chmod 755 "$tmp"
node scripts/media-config.mjs >/dev/null
chmod 755 "$MEDIA_RUN_DIR"
ffmpeg -v error -f lavfi -i testsrc2=size=320x240:rate=25 -t 5 -c:v libx264 -movflags +faststart "$MEDIA_DIR/test.mp4"
ffmpeg -v error -i "$MEDIA_DIR/test.mp4" -c copy "$MEDIA_DIR/test.mkv"
ln -s /etc/passwd "$MEDIA_DIR/link.mp4"
nginx -t -c "$MEDIA_RUN_DIR/nginx.conf" -p "$MEDIA_RUN_DIR"
nginx -c "$MEDIA_RUN_DIR/nginx.conf" -p "$MEDIA_RUN_DIR"
base=$MEDIA_PUBLIC_URL; url=$(node scripts/sign-media-url.mjs test.mp4); mkv=$(node scripts/sign-media-url.mjs test.mkv)
count=0
check(){ if ! "$@"; then echo "FAIL: $1 (check $((count+1)))"; exit 1; fi; count=$((count+1)); echo "PASS $count: $1"; }
request(){ curl -sS --max-time 10 -D "$tmp/headers" -o "$tmp/body" -w '%{http_code}' "$@"; }
status(){ local expected=$1; shift; [[ $(request "$@") == "$expected" ]]; }
header(){ tr -d '\r' < "$tmp/headers" | grep -Eiq "$1"; }
check status 200 "$url"
check cmp "$tmp/body" "$MEDIA_DIR/test.mp4"
check header '^Content-Type: video/mp4$'
check header '^Accept-Ranges: bytes$'
check status 206 -H 'Range: bytes=0-1023' "$url"
size=$(wc -c < "$MEDIA_DIR/test.mp4")
check header "^Content-Range: bytes 0-1023/$size$"
check header '^Content-Length: 1024$'
head -c 1024 "$MEDIA_DIR/test.mp4" > "$tmp/expected"
check cmp "$tmp/body" "$tmp/expected"
check status 206 -H 'Range: bytes=2048-4095' "$url"
dd if="$MEDIA_DIR/test.mp4" of="$tmp/expected" bs=1 skip=2048 count=2048 status=none
check cmp "$tmp/body" "$tmp/expected"
check status 416 -H "Range: bytes=$size-" "$url"
check header "^Content-Range: bytes [*]/$size$"
check status 200 -I "$url"
check status 200 "$mkv"
check header '^Content-Type: video/x-matroska$'
check status 404 "$(node scripts/sign-media-url.mjs missing.mp4)"
check status 403 "$base/movies/test.mp4?token=bad&expires=9999999999"
check status 403 "$base/movies/test.mp4"
check status 403 "${url/test.mp4/test.mkv}"
check status 404 --path-as-is "$base/movies/../test.mp4?token=x"
check status 404 --path-as-is "$base/movies/%2e%2e/test.mp4?token=x"
check status 404 "$base/movies/"
check status 403 "$(node scripts/sign-media-url.mjs link.mp4)"
check status 403 -X POST "$url"
expired=$(node scripts/sign-media-url.mjs test.mp4 1); sleep 2
check status 410 "$expired"
curl -fsS -H 'Range: bytes=0-1023' "$url" -o "$tmp/client1" & a=$!
curl -fsS -H 'Range: bytes=0-1023' "$url" -o "$tmp/client2" & b=$!
wait "$a"; wait "$b"; check cmp "$tmp/client1" "$tmp/client2"
check test "$(wc -c < "$tmp/client1")" -eq 1024
check ffmpeg -v error -ss 2 -i "$url" -t 1 -f null -
check status 200 "$base/health"
check status 403 "${url/\&expires=/\&expires=9}"
check status 404 --path-as-is "$base/movies/%74est.mp4?${url#*\?}"
check status 404 --path-as-is "$base/movies//test.mp4?${url#*\?}"
check status 404 "$base/movies/test.MP4?${url#*\?}"
check status 404 "$base/movies/test.txt?${url#*\?}"
check header '^X-Content-Type-Options: nosniff$'
check header '^Cache-Control: private, no-store$'
check status 206 -H 'Range: bytes=-128' "$url"
tail -c 128 "$MEDIA_DIR/test.mp4" > "$tmp/expected"
check cmp "$tmp/body" "$tmp/expected"
echo "PASS: $count checks. VLC physical-client test remains manual."
