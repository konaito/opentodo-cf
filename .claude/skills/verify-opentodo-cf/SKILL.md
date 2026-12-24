---
name: verify-opentodo-cf
description: Drive OpenTodo's Cloudflare Workers edition (your deployment behind Cloudflare Access, or the local dev.mjs Miniflare stack) the way a user does and capture evidence. Edge checks with curl and a service token, then a browser journey with agent-browser - Access one-time PIN login read from Gmail, first-run setup, quick add, reload, D1 row, service worker install and trust record - with cleanup that removes the test task and restores first_run. Use it to prove a deploy or a worker/ change, and whenever someone asks whether the deployment works.
---

# Verify OpenTodo on Cloudflare Workers

One entry point drives everything:

```bash
.claude/skills/verify-opentodo-cf/scripts/verify.sh <prod|local> [all|doctor|edge|browser|my-turn|urgent|areas|task-areas|agents|screens]
```

Exit code `0` means every check passed, `1` a check failed, `2` the run could not start (launch or doctor failed). Every run writes its evidence to `artifacts/verify/<YYYYMMDD-HHMMSS>-<target>/` in the main checkout (gitignored). The script prints `PASS`/`FAIL` lines and ends with a `summary:` line and the evidence path.

Targets:

- `prod`: the deployment described by `worker/opentodo.config.json` (`domain`, `access.teamDomain`) and `worker/void.lock.json` (the D1 ID). Both files are gitignored; `OTCF_CONFIG` and `OTCF_LOCK` point at copies kept elsewhere. Signs in as `OTCF_EMAIL`, an address the Access policy allows, set in the environment or in `~/.config/opentodo-cf/verify.env` (`OTCF_EMAIL=...`), outside the repository.
- `local`: starts `worker/scripts/dev.mjs` (Miniflare with a locally signed Access JWT) on a free port, as a fresh user `verify-<run>@example.com`, and stops it at the end. It serves whatever is staged in `worker/.void-web` and bundles `worker/src` fresh, so it proves a worker change before it is merged and deployed.

The map of user-facing features and their checks is in [`features/README.md`](features/README.md).

## Launch

- `prod` has nothing to launch. Never run `void deploy` or `cf deploy` to verify.
- `local` runs `cd worker && PORT=<free port> DEV_ACCESS_EMAIL=verify-<run>@example.com node scripts/dev.mjs` in the background and waits up to 90 s for the log line `dev proxy running at` (check `L0`). Prerequisites: `cd worker && bun install && bun run stage:web` once (the staged assets in `worker/.void-web` must exist). It refuses to start when another `node`/`bun` process is running `scripts/dev.mjs`, because every dev.mjs shares `worker/.cloudflare/state/dev` (D1, DO and R2 state).

## Doctor

`verify.sh <target> doctor` is read-only and answers "is this instance worth driving?" (check `D0`):

- tools on PATH: `agent-browser`, `jq`, `curl`, `shasum`, `node`, and for `prod` also `gog` and `cf`;
- `prod`: the Access service token at `~/.config/opentodo-cf/deploy-token.json` (`client_id`, `client_secret`), `GET /__void/ready` through Access answers `{"ready":true,"versionId":...}`, and `gog -a "$OTCF_EMAIL"` can search Gmail;
- `local`: `GET /healthz` on the launched port is 200;
- it records `git rev-parse --short HEAD`, the number of uncommitted paths under `worker/` and `web/` (`local` bundles the working tree, not HEAD), and the sha256 of the staged `worker/.void-web/index.html`, so the run names the build it compared against.

## Drive

`all` runs edge, then browser. Checks, in order:

| ID | What | Pass |
| --- | --- | --- |
| E1 (prod) | unauthenticated `GET /` | 302 to `<access.teamDomain>` |
| E2 | `GET /healthz` with the service token | 200, body `ok` |
| E3 | `GET /api/v1/me` | prod with the service token: 403 `forbidden` (a human identity is required); local: 200 as the dev user |
| E4 | `GET /__void/ready` | 200, `ready: true`; `versionId` is recorded |
| E5/… | `/`, `/index.html`, `/t.html`, `/sw.js` (redirects followed) | 200 and sha256 equal to that file's entry in the served `app-manifest.json` (what the service worker enforces); HTML also carries `Cache-Control: ... no-transform` (without it the zone's Search for Agents rewrites the HTML and the hashes stop matching). The redirect chain is recorded in `hops` |
| E6/… | the same four bodies | sha256 equal to this checkout's `worker/.void-web/<file>`. E5 passing with E6 failing means the deploy is another build (for example CI's after a merge), not an edge rewrite |
| B1 (prod) | Access one-time PIN login | email `OTCF_EMAIL` → `#code` → code from Gmail → back on `https://<domain>` |
| B2 | app shell | `GET /api/v1/me` from the page is 200 with the expected email, and `[data-setup]` or the quick add (`[data-quick-add-row] [role=combobox]`) is present |
| B3 | first-run setup | if `[data-setup]` shows: the prior `user_prefs.first_run`/`welcome` are read from `POST /api/v1/sync`, then `[data-setup-skip]` closes it |
| M1 (local) | My turn is the first screen | the app opens at `/my-turn`; `GET /api/v1/my-turn` answers `off`, the page is `[data-empty-state="my-turn"]` and shows no failure |
| B4 | quick add | from the Inbox (`[data-destination=inbox]`): the title `verify-opentodo-cf <run>` typed into the quick add + Enter shows `li[data-task-id]` with that `[data-row-title]`, and `GET /api/v1/tasks` returns the same id |
| B5 | reload | the app stays on the Inbox, with the same row and API entry |
| B6 (prod) | D1 | `cf d1 query` (read-only `SELECT`) finds exactly one `users` row for `OTCF_EMAIL` |
| B7 | service worker | registration `active == "activated"`, IndexedDB `opentodo-app`/`trust`/`record` has `lastCheck.passed === true` with no `cause`. A `changed-file` cause names its path in `changedFile`. `probe` records each root file fetched with `redirect: 'error'`, the way the worker's install fetches them |

The browser runs in a fresh agent-browser session `otcf-verify-<run>` (headless, 1280×800), never the shared default session and never the person's Chrome. Page-side checks are small scripts in `scripts/js/` run through `agent-browser eval --stdin`; each one is wrapped as `(async (P) => { … })(<json>)`.

`my-turn` (local only) is a journey of its own, not part of `all`. It starts `worker/scripts/fake-observation.mjs` on a free port, points dev.mjs at it, and switches its answers with `GET /scenario/<name>`:

| ID | What | Pass |
| --- | --- | --- |
| M2 | nothing waiting | the empty page, no failure |
| M3-… | `timeout`, `down`, `forbidden`, `login`, `html` | `[data-my-turn-failure]` names `timeout`, `unreachable`, `refused`, `refused`, `unreadable` |
| M4-1280, M4-390 | several items | four rows in `[data-lane=decide]`, and `[data-lane=running]` |
| M5-1280, M5-390 | choosing an item | `[data-work-detail]` opens and `[data-work-open]` links to the item's page in observation |
| M6-1280, M6-390 | following the link | exactly one tab more than before the click, at that address; it is closed again |
| M7 | HTML, Markdown, instructions and `javascript:` links in outside text | shown as text: no element, no script run |
| M8-1280, M8-390 | five failures of three issues, four with a time to retry | one row in Decide, two in the background once it is opened |
| M8-past | a failure whose time to retry has passed | it is in Decide |
| M9-… | clearing a failure | gone after one press (also at 390 px, where Undo in the toast brings it back), gone in a second browser session, listed again when the same run or a new run fails |
| M10 | 200 failures of 100 issues | 100 rows |

Every check of M2 to M10 also fails when the service token appears in the answer, the page or `localStorage`, or when the page scrolls sideways.

`urgent` (local only) is a journey of its own too, with a second browser session as the other device:

| ID | What | Pass |
| --- | --- | --- |
| U1 | `/urgent` with nothing urgent | `[data-empty-state=urgent]`, between Upcoming and Anytime, no red count |
| U2 | tasks made with `POST /api/v1/tasks` | the undated, the late and the subtask with priority 1 are listed, a P2 and a completed one are not; `[data-count-tone=danger]` is 3 |
| U3 | quick add in Urgent | the new task has priority 1 on the server |
| U4 | a second session at 390 px | the same tasks; the four default tabs |
| U5-here, U5-device | completing one there | it leaves both sessions, and the count follows |
| U6 | `PATCH` with priority 4 | it leaves the list |
| U7-… | offline: a reload of `/urgent`, completing a task, then online | listed, gone at once, completed on the server |
| U8 | `g` then `Shift+U` from the Inbox | Urgent opens |

`areas` (local only) makes, orders, changes, deletes and restores areas in the sidebar, with a phone as the second session:

| ID | What | Pass |
| --- | --- | --- |
| A1 | a new account | `[data-testid=sidebar-areas]` under Projects with `[data-new-area]` and `[data-areas-empty]`, no Favourites group |
| A2 | three areas and two projects from their headings | each in its group; `flow_mode` on the server matches |
| A3 | `Alt+ArrowUp` on the third area | the new order here and on the server; every project's `position` is what it was |
| A4, A4-back | Flow → Parallel in the menu, then `PATCH` with `flow_mode: area` | it moves to Projects, then back to its place |
| A5 | an area's page with one task | the task, no progress in the page header |
| A6, A7 | delete from the menu, restore from the Trash | gone and in the Trash, then back in its place with its task |
| A8 | offline reload | both groups |
| A9, A9-areas, A9-drawer | ten projects and six areas at 390 px | two sections and the four tabs; one tap on `[data-to-areas]` shows all six; the drawer has the same order |

`task-areas` (local only) puts tasks in a project and in an area, once at 1280 px and once at 390 px (`T1280-…`, `T390-…`), each with its own project and area:

| ID | What | Pass |
| --- | --- | --- |
| T…-1 | an area chosen in a task's details | rows `[data-fact]` are `area`, `project`; the server has both ids |
| T…-2, -2-count, -2-project | the area's page, its count, the project's page | three tasks, the two of the project naming it; the count is 3; the project names the area |
| T…-3 | a new title written from the area's page | the project's page shows it, and there is one such task |
| T…-4, -4-area | No area | the task stays in its project and leaves the area's list |
| T…-5 | Duplicate | both tasks have both ids |
| T…-6, -6-count | a repeating task completed on the area's page | the record and the next one have both ids; the count is 4 |
| T…-7, -7-project | the area deleted | the project's tasks stay, name no area and keep `area_id` |
| T…-8, -8-area | the area restored from the Trash | its own task and those of the project are listed |

`agents` (local only) starts dev.mjs with `AGENT_CLIENT_IDS=verify-agent.access`; a request that carries `CF-Access-Client-Id` gets the JWT of a service token instead of the person's:

| ID | What | Pass |
| --- | --- | --- |
| G1 | the service token without a key | 401 |
| G2, G2-again | an agent and its key made in Settings | the value is shown once, and not when the page is opened again |
| G3, G3-screen | `POST /api/v1/agent/tasks` with priority 1 | 201; the open Urgent list shows it with the agent's name |
| G4, G4-screen | `POST …/urgent` on a person's task | priority 1; it joins the open list |
| G5, G5-1280, G5-390 | `POST …/comments` with markup in it | the comment is under the agent's name, without the markup |
| G5-history | Version history of that task | names the agent that made it urgent |
| G6-1280, G6-390 | the task the agent made | its details name the agent |
| G7, G7-client, G7-after | complete, delete, lower, unknown fields, sync, export and the rest; another service token | the listed 403 and 400; the task is unchanged |
| G8, G8-stays | stop, start and delete the agent | 401, 200, 401 on the next request; the task and the name stay |
| G9 | the key's value | in no file of the run |

`screens` (local only) opens every screen and settings page at 1280 and 390 px and reads the request log of dev.mjs. It takes about a minute and is not part of `all`; run it after a change to a screen, a route of the Worker, the manifest or a merge from upstream:

| ID | Check | Passes when |
| --- | --- | --- |
| S1 | Chrome's own install check (`Page.getInstallabilityErrors`) behind Access | the manifest is read and there is no error |
| S2, S3 | start page, service worker, manifest and icons with and without the cookie | 200 with it; the manifest is refused without it |
| S4-1280, S4-390 | every screen and settings page | none shows the error panel |
| S5 | the request log | no 302, 404 or other failure |
| S6 | the address of something this edition lacks | it opens a page that is there |
| S7 | a reminder due in 3 s | it appears in the open app |
| S8-here, S8-everywhere, S8-delete | sign out, sign out everywhere, delete the account | the requests succeed, the sign-out address clears the cookie and the next page asks for a sign-in |

Run one part alone with `edge` or `browser`. `browser` alone still runs doctor first.

Never run two `prod` runs at once: they would request Access codes for the same mailbox and purge each other's test task. `verify.sh prod` takes the lock directory `artifacts/verify/.prod.lock` (holding its pid) and exits 2 while another live run holds it; a lock whose pid is gone is taken over.

## Evidence

Each run directory holds:

- `checks.jsonl`: one JSON object per check (`id`, `pass`, `name`, `detail`), the record of what was asserted and what was seen;
- `summary.json`: run id, target, exit code, passed count, failed ids;
- `run.log`: the PASS/FAIL lines and agent-browser's stderr;
- screenshots `01-access-login.png` (prod), `02-app-after-login.png`, `03-task-created.png`, `04-after-reload.png`, `05-after-restore.png`, and `03-task-created.aria.txt` (accessibility snapshot);
- `state-after-login.json`, `prefs-before.json` (first_run/welcome before the run and the account's live tasks), `service-worker.json` (registration, trust record summary, probe);
- `dev-server.log` for `local`;
- for `urgent`: `u1-empty.png`, `u2-1280.png`, `u4-390.png`, `u7-offline.png` and one `U*.json` per check;
- for `task-areas`: `t1280-*.png` and `t390-*.png`, light and `-dark`, and one `T*.json` per check;
- for `areas`: `a1-empty.png` to `a9-390-drawer.png` and one `A*.json` per check;
- for `agents`: `g2-*.png` to `g8-delete.png` and one `G*.json` per screen check;
- for `my-turn`: `m2-empty.png` to `m10-full.png` and one `M*.json` per check.

No secrets go into evidence: the service token is written to a mode-700 temp directory and passed to curl as `-H @file`; the one-time code reaches the browser through `eval --stdin`, never argv or a log; cookies, HAR, console logs and the Access login URL (its `meta=` JWT) are never saved. Proof standards: the browser checks exercise the real user path (Access login, the quick add, a reload) and confirm each side effect through a second view (the API, D1, IndexedDB), not only the screen.

## Cleanup

Cleanup runs from an `EXIT` trap, also after a failed check or Ctrl-C:

- `C1`: deletes and purges every task whose title starts with `verify-opentodo-cf ` (`DELETE /api/v1/tasks/:id`, then `DELETE /api/v1/tasks/:id/purge`), including leftovers of earlier runs;
- `C2` (only when this run closed the setup): writes `first_run` and `welcome` back to their prior values through `POST /api/v1/sync` with the device `verify-opentodo-cf-restore` and checks `rejected == []`;
- `C3`: reloads and waits for `[data-setup="welcome"]`, proving the account is back to its first-run state;
- closes the agent-browser session; for `local`, sends SIGTERM to the dev.mjs pid it started (SIGKILL after 10 s) and nothing else;
- removes the temp directory holding the service-token headers.

It never deletes the user (`DELETE /api/v1/me` exists: never call it), except `local screens`, which deletes its own `verify-<run>@example.com`. It never writes D1 or Durable Objects directly, and never removes the evidence directory.

What stays behind on purpose: on `prod`, each run adds ops to `OTCF_EMAIL`'s op log (the task's create, delete and purge, the skip and the restore) and sends one Access code mail; `first_run`/`welcome` end as ops with the prior value (`""` when there was none) rather than as absent. On `local`, each run leaves its `verify-<run>@example.com` user and workspace in `worker/.cloudflare/state/dev`; that state is disposable.

## Helpers

- `scripts/verify.sh <prod|local> [all|doctor|edge|browser]`: the whole run, above.
- `scripts/otp.sh <since-epoch-seconds> [timeout-seconds]`: prints the 6-digit Access code for `OTCF_HOST` that `OTCF_EMAIL`'s Gmail received at or after `<since>` (read-only `gog`, polls every 5 s, exit 4 on timeout). stdout is only the code; capture it in a variable and never echo it. `OTCF_MAIL_ACCOUNT` and `OTCF_HOST` override the account (default `OTCF_EMAIL`) and host (`verify.sh` sets it from `domain`).
- `scripts/js/*.js`: page-side bodies (`state`, `prefs`, `find-task`, `urgent`, `areas`, `task-areas`, `agents`, `screens`, `leave`, `sw`, `delete-tasks`, `restore-prefs`); `verify.sh`'s `page` function shows how to run one by hand against a session.
- `OTCF_ARTIFACTS=<dir>` moves the evidence root.

To keep the map honest as the app changes, use `/pstack:maintain-verification-skill`.
