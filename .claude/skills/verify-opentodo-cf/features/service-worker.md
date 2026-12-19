# Service worker install

The app registers `/sw.js` on load. Its install fetches the signed file list `app-manifest.json`, downloads every `load: install` file with `redirect: 'error'`, checks each sha256, and writes a trust record. Offline use and the signed-web-app checks depend on that install succeeding.

## Sub-features

- `sw-register` keeps a registration whose active worker is `activated` and controls the page.
- `sw-trust` writes IndexedDB `opentodo-app`, store `trust`, key `record`, with `lastCheck.passed === true` and no `cause`.
- `sw-changed-file` reports a file whose bytes differ from the list as `cause: "changed-file"` with its `path`.

## How to get to it (user POV)

- Open the app once while online; reload; the app then works offline.

## Driving it with verify.sh

Preconditions:

- Signed in (`B2` passed); the page has been open since login (registration happens on the first load).

- **Install and trust.** `scripts/js/sw.js` polls (20 s per call, up to three calls) for `navigator.serviceWorker.getRegistration()` with an active worker and a trust record with `lastCheck`. `B7` passes when `registration.active == "activated"`, `lastCheck.passed === true` and there is no `cause`.
- **Diagnosis.** The same script fetches `/app-manifest.json`, `/index.html`, `/t.html`, `/registerSW.js` and `/sw.js` with `redirect: 'error'`. A `throws TypeError` there means the edge redirects a listed file and the install cannot succeed.
- **Proof.** `service-worker.json` holds the registration, `mode`, `refuse`, the installed `version` and file count, `lastCheck`, `changedFile` and `probe`.

## Gotchas

- 2026-12-20, prod version `059c47bf-135c-4003-ae3e-6c6b5b69d143`: `B7` fails. `html_handling: auto-trailing-slash` answered `/index.html` with 307, the install's `redirect: 'error'` fetch threw, the install was rejected, and the registration disappeared without a trust record. Commit 492848d84 serves both files with 200; `local` on that commit passes `B7` (`self-built` mode, 612 files). Re-run `prod` after the deploy from `main`.
- Never call `navigator.serviceWorker.register` from a check: it hides a page that fails to register on its own.
- The list is unsigned on this deploy (`version: "0.0.0-dev"`, `mode: "self-built"`, `refuse: false`): a mismatch is recorded, not refused.
- On 2026-12-20 an `agent-browser eval` that waited 60 s failed after about 30 s with `Failed to read: Resource temporarily unavailable (os error 35)`; 20 s waits passed. Keep page-side waits at 20 s and loop in the shell.
- `B7` failing with `registration.installing: true` and no trust record means the install was still downloading after three 20 s waits (552 files on a cold cache), not that it failed. Rerun `verify.sh <target> browser` before reading it as a failure.
