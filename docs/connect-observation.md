---
title: Connect observation
summary: Read what waits in observation into My turn on the Workers edition, with a Cloudflare Access service token.
audience: admin
section: Integrations
specs: [my-turn]
screens: []
order: 90
---
# Connect observation

The Workers edition reads observation into [My turn](my-turn.md) through a Cloudflare Access service token. Set these on the Worker:

| Variable | Value |
| --- | --- |
| `OBSERVATION_URL` | The address of observation, with `https` |
| `OBSERVATION_CLIENT_ID` | The service token's client id |
| `OBSERVATION_CLIENT_SECRET` | The service token's client secret, as a secret |
| `YONABE_URL` | Optional: the address **Conversations** opens |

Without `OBSERVATION_URL` the screen shows your tasks only. The token stays on the server. Everyone who can sign in to this app can read what waits in observation, so connect it only where you are the only person who can.

When observation can't be read, the screen keeps your tasks and says why: it took too long, it can't be reached, it refused the token, its answer can't be read, or a setting is missing. It asks again every two minutes while the screen is open, and when you press **Retry**.
