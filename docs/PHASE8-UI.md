# Phase 8 — Cinematic UI preview

This frontend-only patch targets the cloud edition deployed from `main` (commit `dd75b0e`). The two replaced source files were checked against the previously retrieved GitHub blob hashes: main.tsx `8cdcaae88377a5e0f15cb24f54d60bd15be50cd3`, index.css `89b275e2d7d768cc7f6cb5e19fb44886dacd4584`. Do not overwrite subsequent local changes without reviewing the diff. No dependencies, lockfile, backend, credentials, infrastructure, or agent files are included. Apply on a development branch only.

## Features
- Dark indigo cinematic shell, responsive side/bottom navigation, spotlight carousel, movie details, search and browser-local per-account watchlist.
- Real promotional artwork references for Aavesham, Manjummel Boys, Bramayugam and Premalu; reference source links in details. Images are remote and can fail or change. Verify rights and provider terms before publishing; use licensed artwork or an authorized metadata service for production. No TMDB key or live TMDB integration is included.
- Discovery titles cannot be played unless a matching explicitly associated filename is returned by the existing authenticated media catalogue. Edit the exact filename associations in `CinemaLibrary.tsx` to match authorized media. This does not upload videos, grant rights, or independently confirm that an R2 object exists.
- Existing room controls, host permissions, real presence, chat, voice, device setup and cloud API paths are retained. Social tabs hide the existing mounted SocialPanel instead of reconnecting or interrupting voice; active microphone audio continues when navigating away within the same room until Leave voice or leaving the room/signing out. Remote voice remains limited by the existing lack of STUN/TURN.
- Room progress uses existing reported player duration and authoritative timeline when available. The browser does not play movies itself.

## Windows preview
1. In the existing cloud project, create or switch to `ui-redesign`. Unzip the patch in the project root (contains `apps/` and `docs/`), overwriting only the two specified frontend files and adding the new component and this document. Preserve the current working `package-lock.json`.
2. Run `npm ci`, `npm run typecheck`, `npm run build`, `npm test`, `npm audit`. Do not publish if failures or unresolved security advisories remain.
3. Use a development backend or the existing local setup. For UI-only preview against cloud, do not redirect cookies or API calls to production from another origin; use an isolated staging service and separate test database. Never run a second backend writer against the production Neon database. Local development commands are `npm run dev` after configuring local development environment as in the earlier README. Local data is temporary unless a separate test database is configured.
4. Review login/register, invitation links, create/join/leave, media search, bookmark, details, real room controls, tab switching without socket reconnect, pairing commands, microphone controls and mobile viewport. Confirm poster loading, legal reuse, keyboard navigation and signed playback. Do not merge or deploy automatically.

## Verified here
- TypeScript TSX parsing and transpilation: passed for main.tsx, CinemaLibrary.tsx, SocialPanel.tsx.
- Frontend strict TypeScript check: passed with recovered archived Windows dependency types, not a fresh npm install.
- CSS parsing: passed.
- `npm ci`: blocked by DNS failure for registry.npmjs.org (pg).
- Vite production build: blocked by missing Linux-specific Rollup native dependency in recovered Windows dependencies.
- Full application tests, fresh dependency audit, browser screenshot, live poster loading, remote playback, and deployment: not verified. Production untouched.

## Remaining scope
Live TMDB metadata, persistent cross-device watchlists, actual trending/recent release metrics, watch history, notification feed, installer and remote voice infrastructure are not included. No fabricated values or controls for these are shown.
