## Why

The Workers edition has a part of the Go server's API, but its app showed everything. Opening a screen asked for endpoints that answer 404, settings failed when pressed, and Access answered the manifest with a 302, so the app could not be installed. See [konaito/opentodo-cf#18](https://github.com/konaito/opentodo-cf/issues/18).

## What changes

- The server says what it does not have, in `unavailable` of `auth/status`. The app leaves those parts out, and their addresses open a page that is there.
- A script compares the app's calls with the Worker's routes, writes the table and fails when either side moves.
- The manifest is requested with the sign-in cookie.

## Scope

- In: what is shown in the Workers edition, the manifest link, the script and the local imitation of Access.
- Out: the server side of what is missing, Access's policies, and the Go edition's screens, which do not change. No item of ROADMAP.md.
