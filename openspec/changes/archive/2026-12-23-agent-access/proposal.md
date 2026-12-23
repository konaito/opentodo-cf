## Why

The Workers edition is behind Cloudflare Access, and every route needs a person's sign-in. An unattended agent cannot add a task or say that one is urgent. See [konaito/opentodo-cf#17](https://github.com/konaito/opentodo-cf/issues/17).

## What changes

- An agent gets its own key, made and stopped by its owner in Settings.
- With an Access service token and that key it reads tasks, adds one, marks one urgent and adds a comment, at `/api/v1/agent/*`. Everything else is refused.
- A task or comment an agent made names it: one additive field, `agent_name`, on `task` and `comment`.

## Scope

- In: the Workers edition's routes, keys, limits and settings page; the name on rows, details, comments, activity and history; the setup guide.
- Out: MCP ([#20](https://github.com/konaito/opentodo-cf/issues/20)), editing, completing or deleting by an agent, agents for encrypted accounts, and the Go server, which keeps its own agent accounts. No item of ROADMAP.md.
