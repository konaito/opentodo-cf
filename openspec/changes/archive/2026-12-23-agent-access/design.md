## D1. Two proofs, in this order

The Access JWT is verified first, then its `common_name` must be in `AGENT_CLIENT_IDS`, then the agent's key must match. Access has to be passed anyway, and one service token cannot tell agents apart or be stopped for one of them. The key is not in `Authorization`, because Access can use that header itself. Rejected: one service token per agent (each needs a visit to the dashboard and a deploy) and a path opened in Access (it removes the outer check).

## D2. A list of what is allowed

The routes are the permission. There are no scopes to configure, and the router refuses the rest, so a new route elsewhere never opens to agents by accident. An unknown field in a body is an error, not ignored.

## D3. Who made it is one additive field

`guest_name` reads as "(guest)" and belongs to task pages. `agent_name` is a copy of the name, so it stays when the agent is deleted. The Workers edition accepts it from the agent routes only; the Go server treats it as any other field of the author. The device of the ops is `agent:<agent id>`, which people's devices cannot use.

## D4. Limits that cost nothing when they refuse

The counts are on the agent's row and one conditional `UPDATE` counts a request, so requests at the same time cannot pass the limit together. A refusal reads and does not write. A list reads an index from a cursor and looks at up to 200 entities.

## D5. A repeated request

The id of what is made comes from the agent, the kind and the `Idempotency-Key`; the id of its `created_at` op is a hash of the content. The Durable Object checks both in the transaction that writes. No extra table, and nothing expires.

## D6. Encryption

The server cannot read an encrypted account's tasks, and an agent's text would be stored in the clear beside them. So those accounts have no agents.

## Impact

- Data: `agent_name` on `task` and `comment`; D1 tables `agents` and `agent_tokens` (`0002_agents.sql`).
- Interface budget: no new destination, shortcut or settings page. The Agent accounts page shows what this server has.
- No dependency, no outbound request. One optional setting.
