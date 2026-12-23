---
title: What the Workers edition leaves out
summary: The parts of OpenTodo that need the Go server, and what the app does without them on Cloudflare Workers.
audience: admin
section: Integrations
specs: [unavailable-parts]
screens: []
order: 43
---
# What the Workers edition leaves out

On [Cloudflare Workers](https://github.com/konaito/opentodo-cf#limits) the server has a part of what the Go server has. The app shows only what works there. The address of anything else opens the nearest page that is there.

The [list](https://github.com/konaito/opentodo-cf#limits) is in the setup guide, in [Japanese](https://github.com/konaito/opentodo-cf/blob/main/.github/README.ja.md#制限) too. Each missing endpoint is in [worker/ENDPOINTS.md](https://github.com/konaito/opentodo-cf/blob/main/worker/ENDPOINTS.md).

## Reminders

A reminder appears only while OpenTodo is open. There are no push notifications.

## Routines

Routines already in your data stay there and in the export. They do not run.

## Sharing

Add someone who already has an account by email. There are no invitation links and no public links.

## Encryption

Encryption cannot be turned on. An account that already has it keeps its settings as they were.

## On the home screen

Sign in through Cloudflare Access, then install the app from the browser as in [Install the app](install-app.md).
