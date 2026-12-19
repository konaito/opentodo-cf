# OpenTodo on Cloudflare Workers (Protected by Cloudflare Access)

Zero-container deployment of OpenTodo using Cloudflare Access, Cloudflare Workers, Static Assets, D1, SQLite-backed Durable Objects, and R2, deployed with [Void](https://void.cloud) (`worker/void.config.ts`). The Void project lives in `worker/`, apart from the upstream root (the root `.env.example` belongs to the Go server).

## Architecture

- **Cloudflare Access**: Protects the custom domain (`todo.konaito.com`) via One-Time PIN (up to 50 free Zero Trust users) with `workersDev: false` and `previewUrls: false`. Worker verifies `Cf-Access-Jwt-Assertion` (`iss`, `aud`, signature, expiry) using `jose` against `${CF_ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs` and auto-provisions the user + default workspace in D1.
- **Workers + Static Assets (`web/`)**: Serves the built React PWA (`index.html`, `t.html`, `sw.js`, `app-manifest.json`), routing `/api/*` and `/healthz` to the Worker first (`runWorkerFirst`).
- **D1 (`opentodo-db`)**: Stores user directory (`id`, `email`, `name`, `storage_used_bytes`), workspaces, shared project membership index, R2 attachment refs, and E2EE wrapped key records.
- **Durable Objects with SQLite (`UserSyncDO`, `ProjectScopeDO`)**:
  - `UserSyncDO` (`user:<userId>`): Strictly isolated per-user SQLite op log, materialized entity fields, purge markers, and unified sync cursor.
  - `ProjectScopeDO` (`project:<projectId>`): Authoritative LWW op log initialized only when a project is shared with other members.
  - Idle hibernation: `/api/v1/sync/events` returns `204 No Content`, so the PWA performs immediate push on edit plus 30 s polling with zero idle DO wakeups.
- **R2 (`opentodo-blobs`)**: Stores uploaded attachment binaries with SHA-256 verification and per-account storage quotas.

## Local Development

```bash
npm --prefix web ci
cd worker
bun install
bun run stage:web   # builds web/ and stages internal/web/dist (ungzipped) into worker/.void-web
bun run dev         # Miniflare with a signed RS256 Access JWT at http://127.0.0.1:8787
bun run typecheck
bun run test
```

## Production Deployment (Void)

`void deploy` runs `node scripts/stage-web.mjs && vite build` (`inference.build`) and uploads the standalone Worker (`cloudflare.main`) with the staged assets. The Durable Object classes go to Cloudflare as `exports` (sqlite), the same form the earlier `cf deploy` used, so no class migration is applied again. The Worker answers `GET /__void/ready` behind Access for the deploy readiness check, so the deploying shell needs an Access service token:

```bash
cd worker
export CF_ACCESS_READINESS_ORIGIN=https://todo.konaito.com
export CF_ACCESS_CLIENT_ID=... CF_ACCESS_CLIENT_SECRET=...
CI=1 ./node_modules/.bin/void deploy --platform cloudflare </dev/null
```

Only the first deploy runs from a shell. Later deploys run from GitHub Actions on merge to `main`.

## Emergency Kill Switch

Set `KILL_SWITCH = "1"` (or `OPENTODO_KILL_SWITCH=1` at build time) to pause all write requests (`503 service_unavailable`) while keeping reads available.
