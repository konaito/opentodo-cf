# OpenTodo on Cloudflare Workers: verification map

This directory is the maintained source for verifying what a person sees at your deployment (and the local dev.mjs stack). Read the index, then use the matching feature file as the recipe. `../SKILL.md` has the harness: launch, doctor, evidence and cleanup.

## Baseline preconditions

- `prod`: `~/.config/opentodo-cf/deploy-token.json` holds an Access service token; `gog -a "$OTCF_EMAIL"` can read Gmail; `cf` is logged in to the account that owns D1 `opentodo-db`.
- `local`: `worker/node_modules` installed and `worker/.void-web` staged (`cd worker && bun install && bun run stage:web`); no other `node scripts/dev.mjs` running.
- Run `verify.sh <target> doctor` first; it must print `PASS D0`.
- Never drive an agent-browser session the run did not open; the run opens `otcf-verify-<run>`.

## Driving conventions

- Every recipe starts from `verify.sh <target> browser` (or `all`), which signs in and reaches the app shell.
- Judge by data attributes, ARIA roles and API responses, never by visible text: the UI follows the browser's language (the headless browser renders Japanese).
- Treat commands and selectors as literal.
- Restore what a recipe changes: the test task is purged and `first_run`/`welcome` are written back by the cleanup trap.

## Proof and skip reporting

- Each check writes one line to `checks.jsonl` with what it saw.
- UI proof pairs a screenshot with the API or storage state behind it.
- A check that cannot run (login failed, doctor failed) is reported as not run, never as passed through another path.

## Feature entry contract

Each feature file starts with an H1 and one paragraph, then four H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with verify.sh`, `Gotchas`.

## Features

- [Access gate and served files](./edge.md): the Access redirect, health and readiness, and the HTML and worker files byte for byte.
- [Sign in](./sign-in.md): the Access one-time PIN, read from Gmail.
- [First-run setup](./first-run-setup.md): the full-page setup on a fresh account, skipping it, and putting it back.
- [My turn](./my-turn.md): the first screen, with observation unconnected, answering, failing and hostile (fake, local only).
- [Urgent](./urgent.md): every open priority 1 task, its red count, a second device and offline (local only).
- [Areas](./areas.md): projects and areas in two groups, their order, kind, Trash and phone screen (local only).
- [Agents](./agents.md): an unattended agent's key, what it may do with curl, and its name on the screen (local only).
- [Screens](./screens.md): every screen without a 404 or 302, installing behind Access, reminders, signing out and deleting the account (local only).
- [Quick add a task](./quick-add.md): creating a task from the quick add and seeing it survive a reload and reach the server.
- [Service worker install](./service-worker.md): the signed-app install check and its trust record.
