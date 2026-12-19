# Access gate and served files

Cloudflare Access stands in front of every path. A person without a session is sent to the Access login; a service token reaches the Worker, which answers health and readiness but refuses user APIs. The HTML entry points and the service worker are served byte for byte as built, with `no-transform` on the HTML.

## Sub-features

- `edge-gate` sends an unauthenticated `GET /` to the Access login (302).
- `edge-health` answers `/healthz` with `ok` behind Access.
- `edge-me` refuses `/api/v1/me` to a service token (403 `forbidden`).
- `edge-ready` answers `/__void/ready` with `ready: true` and the deployed `versionId`.
- `edge-files` serves `/`, `/index.html`, `/t.html` and `/sw.js` equal to their entries in the served `app-manifest.json`.
- `edge-build` serves the same bytes as this checkout's `worker/.void-web`.

## How to get to it (user POV)

- Open https://todo.konaito.com in a browser without an Access session.
- Call the URLs with the Access service token headers `CF-Access-Client-Id` and `CF-Access-Client-Secret`.

## Driving it with verify.sh

Preconditions:

- `verify.sh prod doctor` prints `PASS D0`.

- **Gate.** Run `verify.sh prod edge`. `E1` passes when the status is 302 and the redirect origin is `https://fybejp.cloudflareaccess.com`.
- **Health, me, ready.** Same run. `E2` 200 `ok`; `E3` 403 with `error.code == "forbidden"` (local: 200 as the dev user); `E4` `ready: true`, `versionId` recorded in `detail`.
- **Files.** Same run. Each `E5/<path>` follows redirects, compares the body's sha256 with the entry for that file in the served `app-manifest.json` (decoded from its `payload`) and, for HTML, requires `no-transform` in `Cache-Control`. `detail.hops` shows the status chain (for example `307>200`).
- **Build.** Each `E6/<path>` compares the same body with `worker/.void-web/<file>`.
- **Proof.** `checks.jsonl` lines `E1`…`E6/sw.js`.

## Gotchas

- `E6` compares production with the local staged build. After a merge, production is CI's build: `E6` can fail while `E5` passes, which means another build, not an edge rewrite. `D0` records the commit and the staged `index.html` hash.
- Before commit 492848d84, `html_handling: auto-trailing-slash` answered `/index.html` and `/t.html` with 307 to `/` and `/t`. `E5` and `E6` still pass then (they follow redirects); the service worker does not (see `service-worker.md`).
- macOS's resolver may cache an old NXDOMAIN for todo.konaito.com; `dig @1.1.1.1 todo.konaito.com` tells a DNS cache problem from an outage.
- The service-token headers never go on the command line: `verify.sh` writes them to a mode-700 temp file and passes `-H @file`.
