# OpenTodo on Cloudflare Workers

How the Workers edition in `worker/` is built, tested and kept up with upstream. To install it, read [.github/README.md](.github/README.md).

The Void project lives in `worker/`, apart from the upstream root (the root `.env.example` belongs to the Go server).

## Architecture

- **Settings**: `worker/lib/settings.ts` reads `worker/opentodo.config.json`, stops with a list of every missing or wrong value, and returns the Void configuration. `worker/void.config.ts` only calls it. `OPENTODO_CONFIG` points at a file elsewhere.
- **Secrets**: `worker/env.ts` declares the names `void secret put` accepts. Keep every one optional, or a deployment without it stops, and never declare a name that `workerVars` in `worker/lib/settings.ts` sets, or the build stops.
- **Cloudflare Access**: protects the custom domain, with `workers_dev: false` and `preview_urls: false`. The Worker verifies `Cf-Access-Jwt-Assertion` (`iss`, `aud`, signature, expiry) with `jose` against `${CF_ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`, refuses an email that is not in `ACCESS_ALLOWED_EMAILS` when that variable is set, and creates the user and their default workspace in D1. A refused address is named on the sign-in screen, which ends the Access session and returns through `/api/v1/auth/continue`, an address the service worker leaves to the server.
- **Agents**: a service token gets `403` from every route except `/api/v1/agent/*` (`worker/src/routes/agentAccess.ts`), which needs a Client ID in `AGENT_CLIENT_IDS` (`access.agentClientIds`) and an agent's key in `X-OpenTodo-Agent-Key`, and checks on every request that the key's owner is still active and allowed. An unknown path or method there is `403`. Agents and hashes of their keys are in D1 (`agents`, `agent_tokens`); request counts are on the agent's row, and a refused request writes nothing. What an agent writes goes through the same op log with the device `agent:<agent id>`. `task.agent_name` and `comment.agent_name` are accepted from that route only: `ScopeStorage` refuses them from sync and REST. The area of a task is read by `worker/src/agents/taskArea.ts`, which keeps the rules of `web/src/lib/taskArea.ts`, except that a project more than 64 levels deep is in no area; `worker/test/taskArea.test.ts` runs the app's cases against it. A list looks up only the projects and parents of its page, at most 200 of each, and ends the page early past that.
- **Workers + Static Assets (`web/`)**: serves the built React PWA (`index.html`, `t.html`, `sw.js`, `app-manifest.json`). `/api/*`, `/healthz` and `/__void/*` go to the Worker first.
- **D1**: users, workspaces, the shared project membership index, R2 attachment references and E2EE wrapped key records. Migrations are in `worker/db/migrations`, where `void deploy` applies them.
- **Durable Objects with SQLite**:
  - `UserSyncDO` (`user:<userId>`): one user's op log, materialized entity fields, purge markers and sync cursor.
  - `ProjectScopeDO` (`project:<projectId>`): the last-write-wins op log of a shared project, created when the project is first shared.
  - `/api/v1/sync/events` returns `204 No Content`, so the PWA pushes on edit and polls every 30 s, and idle objects are not woken.
  - `POST /api/v1/sync` refuses a well-formed change of an entity or field this Worker does not know alone, with `unknown_field`, before it reaches an object. The PWA keeps the change and sends it again with a poll at least 60 s later, so a field needs no particular order between the PWA and the Worker. REST and agent routes answer `invalid_input` for it.
- **R2**: attachment files, with SHA-256 verification and a quota per account.

## Development

```bash
npm --prefix web ci
cd worker
bun install
bun run stage:web   # builds web/ and stages internal/web/dist (ungzipped) into worker/.void-web
bun run dev         # Miniflare with a signed RS256 Access JWT at http://127.0.0.1:8787
bun run typecheck
bun run test
OPENTODO_CONFIG=opentodo.config.example.json bun run build
```

`bun run dev` needs no settings file. It passes `OBSERVATION_URL`, `YONABE_URL`, `OBSERVATION_CLIENT_ID`, `OBSERVATION_CLIENT_SECRET`, `ACCESS_ALLOWED_EMAILS`, `AGENT_CLIENT_IDS` and `SOURCE_URL` from the shell to the Worker, and lets requests out to the origin of `OBSERVATION_URL` only. A request with a `CF-Access-Client-Id` header gets the JWT of that service token instead of the person's.

The dev server stands behind an imitation of Access (`worker/scripts/fake-access.mjs`): a request without its cookie gets the 302 to a sign-in, as in production. `curl` therefore needs `-H 'Cookie: CF_Authorization=session'` or `-L` with a cookie jar. `REQUEST_LOG=<file>` writes one line per request.

`worker/test/private-values.test.ts` fails when an account ID, a team name, an email address or a similar value of a real deployment is in this fork's own files. Put your own words to look for, one per line, in `.private-values` (gitignored).

## Deploying

`void deploy` runs `node scripts/stage-web.mjs && vite build` (`inference.build`) and uploads the standalone Worker (`cloudflare.main`) with the staged assets. The Worker answers `GET /__void/ready` behind Access for the deploy's readiness check, so the deploying shell needs an Access service token.

This repository deploys nothing by itself. To deploy from CI, keep `opentodo.config.json` and `void.lock.json` in a private repository, and have its workflow check out this one at a chosen commit, copy both files into `worker/` and run `void deploy --platform cloudflare`. Stop before deploying if the build changes `void.lock.json`: the settings then describe another Worker, address or database.

## Merging upstream

```bash
git fetch upstream
git switch -c merge-upstream origin/main
git merge upstream/main
cd worker && bun run endpoints && bun run test
```

Run the tests before you push. Upstream's workflows are kept in `.github/upstream-workflows`, where GitHub does not run them. Git follows that rename when upstream edits them, but a workflow that upstream adds lands in `.github/workflows` without a conflict and would run on the push. `worker/test/workflows.test.ts` fails when that happens: move the new file with `git mv`.

`bun run endpoints` compares what `web/src` calls with the Worker's routes and rewrites `worker/ENDPOINTS.md`. It fails when the app calls something new that the Worker lacks, when a name in `worker/lib/unavailable.ts` hides an endpoint that has arrived, and when a name hides nothing in the app. Add the endpoint, or add its name there and in `web/src/lib/unavailable.ts` and leave out what needs it. `auth/status` sends the names as `unavailable`; the Go server sends none, so its app is unchanged.

Upstream's `make repo-check` and `make deploy-check` read the workflows from `.github/workflows`, so parts of them fail in this fork. This fork's CI runs neither.

`README.md` stays as upstream wrote it. GitHub shows `.github/README.md` instead.

## Emergency stop

Set `"killSwitch": true` and deploy, or set the `KILL_SWITCH` variable to `1` on the Worker. Writes get `503 service_unavailable`, and `POST /api/v1/sync` with them; reads keep working.
