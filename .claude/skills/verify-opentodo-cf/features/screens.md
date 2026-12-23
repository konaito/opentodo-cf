# Screens

Every screen and settings page opens without asking the server for something it does not have, and the app installs behind Access.

## Sub-features

- `screens-requests` no screen's request is answered with 302, 404 or another failure.
- `screens-install` Chrome finds nothing against installing, and the manifest stays behind Access.
- `screens-elsewhere` the address of a part this edition lacks opens a page that is there.
- `screens-reminder` a reminder appears while the app is open.
- `screens-leave` signing out, signing out everywhere and deleting the account go through.

## How to get to it (user POV)

- Open each entry of the sidebar and each page of Settings.
- Settings, Account, Security has the sign-outs and the deletion.

## Driving it with verify.sh

- `verify.sh local screens` runs `S1` to `S8`. `scripts/js/screens.js` walks the pages, `scripts/install-check.mjs` asks Chrome over CDP, and `scripts/js/leave.js` leaves the account.
- `requests.jsonl` in the evidence has one line per request, with `signedIn` and where a 302 led.

## Gotchas

- The browser fetches a manifest without cookies unless its link says `crossorigin="use-credentials"`. Only a server that checks the cookie shows this, so dev.mjs imitates Access.
- `S8-delete` deletes the run's own account. The next page load makes it again, so `C3` still finds the first-run setup.
- A new part of the app that needs a missing endpoint fails `worker/test/endpoints.test.ts` before it fails here.
