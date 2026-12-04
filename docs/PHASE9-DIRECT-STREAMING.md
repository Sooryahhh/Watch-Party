# Phase 9A — Approved direct video streams

This incremental patch is based on the current Phase 8 source files. It adds a second media provider while preserving existing private R2/Nginx signing, database schema, room IDs, and WebSocket synchronization. It does not integrate MovieBox's third-party sources, TMDB, HLS/DASH, quality selection, subtitles, signed URL renewal or automatic library discovery. No upstream API authorization has been verified. Use only media you are authorized to stream. The software license of MovieBox-TUI does not authorize its content.

## Configuration

Leave `EXTERNAL_MEDIA_URLS` unset to retain existing functionality. Configure it on Render only when ready, in Environment, using a JSON array of file/URL entries. For example (illustrative URL, not a playable movie):

```json
[{"file":"external_Open_Movie.mp4","url":"https://cdn.example.com/videos/open.mp4"}]
```

Use unique `external_` aliases ending in `.mp4` or `.mkv`. These are stable room media IDs, not local files. Choose direct immutable HTTPS files with a corresponding extension, publicly resolvable trusted CDN host, no redirects, no credentials, no query string or fragment, finite duration, and byte-range seeking. Verify rights, actual content, accessibility, and seeking before adding. Never reuse an alias for a different movie cut. Do not enter private network endpoints or sources that redirect; VLC itself can follow redirects and this patch does not enforce final destination or DNS resolution. Exact local approval is a trust boundary, not a complete sandbox.

Each participant must update the agent and independently add the same reviewed JSON array to the agent's local environment (for example `apps/vlc-agent/.env` using `EXTERNAL_MEDIA_URLS='[...]'`). Do not overwrite existing `.env`, passwords or tokens. Do not paste unreviewed manifests from other users. If agent launch uses a different dotenv working directory, set the variable in the launching shell or the effective agent dotenv file. The server never provides the local allowlist. Missing approval rejects external URLs; existing R2 playback remains unchanged. The external movie names appear in the existing playable catalogue and use fallback artwork unless other metadata exists. Full films are not stored on Render or R2 when external mode is used; VLC buffers data as normal.

## Installation and release gate

1. Back up local changes and extract patch into the Watch Party repository root. Review `git diff` and `git status`; do not overwrite unrelated changes. Verify current main before applying.
2. Run `npm ci --include=dev`, `npm run typecheck`, `npm run build`, `npm test`. Do not deploy if anything fails.
3. Test local room loading of approved external and existing R2 media, with two updated agents, including seeking, pause/resume, same movie version, and rejection by an agent without approval.
4. Commit only patch files and push to a feature branch. Keep the current Render live commit untouched until review. Render's existing single-writer deployment issue remains: do not assume another deployment will succeed. Arrange a safe deployment window before merging and deploying; this patch does not modify the handover or database lock.
5. On Render set the reviewed manifest as an optional environment variable only after the patch is ready. Changing environment settings may trigger a deploy. Keep existing environment keys intact. Update each agent manifest locally.

## Verification scope

Isolated tests exercise parser, provider wrapper, agent URL guard and mocked VLC API. The full workspace dependency installation was unavailable in the build environment; full typecheck/build, real VLC playback, upstream media rights and production deployment are not verified here.
