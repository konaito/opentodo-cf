## D1. The server names what is missing

`auth/status` already reaches every start of the app. A list of what is missing, not of what is there, keeps an answer without the field meaning "everything", so the Go server and its app need no change. Rejected: a build flag (two builds of one app) and asking whether this is the Workers edition at each place.

## D2. Remembered on the device

The list is kept in local storage and used until the next answer, so an offline start shows the same screens and nothing appears and then goes. An answer without the field keeps the remembered list.

## D3. The list is checked against the code

`worker/lib/unavailable.ts` maps each name to endpoints. `worker/scripts/endpoints.mjs` reads the calls from `web/src` and the routes from the Worker. A missing endpoint without a name, a name whose endpoint has arrived and a name the app never asks about each fail the tests.

## D4. No empty answers

An endpoint that takes a write and drops it, or always answers with nothing, hides what is missing. The app does not ask instead.

## D5. A section with one page left

It opens that page directly, so there is no list with a single row.

## D6. Encryption

Turning it on is left out. An account that has it is not told that it is missing, so its settings stay as they were.

## D7. The manifest

A browser fetches a manifest without cookies, and Access answers with a redirect to another origin. `crossorigin="use-credentials"` sends the cookie. Rejected: letting the manifest past Access.

## Impact

- Data: none removed. Routines stay in the data and the export.
- Interface budget: fewer entries in the Workers edition, none added.
- No dependency, no outbound request, no setting. First load grows by about 0.4 KB.
