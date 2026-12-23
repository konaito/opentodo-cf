# Agents

An unattended agent reads tasks, adds one, marks one urgent and adds a comment with its own key, and nothing else.

## Sub-features

- `agent-keys` makes, stops and deletes an agent and its keys in Settings.
- `agent-write` adds a task, marks one urgent and adds a comment through `/api/v1/agent/*`.
- `agent-refuse` refuses every other operation and address.
- `agent-name` shows which agent made a task or a comment.

## How to get to it (user POV)

- Settings → AI → Agent accounts. The agent itself uses curl.

## Driving it with verify.sh

- `verify.sh local agents` runs `G1` to `G9`. The key goes from the page to a mode-700 temp directory and to curl as `-H @file`.
- Limits, expiry, sharing, encryption, repeated requests and forged names are checked by `worker/test/agents.test.ts`, not in the browser.

## Gotchas

- An idle page polls the server every 30 s, so what the agent writes can take that long to show. `expect_agents` waits up to 40 s.
- One agent has 60 requests a minute. The journey uses about 20.
