# OpenTodo on Cloudflare Workers (Protected by Cloudflare Access)

Zero-container deployment of OpenTodo using Cloudflare Access, Cloudflare Workers, Static Assets, D1, SQLite-backed Durable Objects, and R2, managed via `cf` CLI (`cloudflare.config.ts`).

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
npm ci
npm --prefix web ci
npm run build
npm run dev       # Starts Miniflare local proxy with signed RS256 Access JWT at http://127.0.0.1:8787
npm run test:worker
```

## Production Deployment (`cf` CLI)

```bash
cf d1 create --name opentodo-db
cf r2 buckets create --name opentodo-blobs
# Create Access App (self_hosted, custom domain) BEFORE deploying domain route, then:
npm run build
CLOUDFLARE_D1_ID=<your-d1-id> CLOUDFLARE_ACCESS_AUD=<your-aud-tag> cf deploy --prebuilt
```

## Emergency Kill Switch

Set `KILL_SWITCH = "1"` (or `OPENTODO_KILL_SWITCH=1` at build time) to pause all write requests (`503 service_unavailable`) while keeping reads available.
