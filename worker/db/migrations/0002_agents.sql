CREATE TABLE IF NOT EXISTS agents (
  id              TEXT PRIMARY KEY,
  owner_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  created_at      INTEGER NOT NULL,
  disabled_at     INTEGER,
  deleted_at      INTEGER,
  minute          INTEGER NOT NULL DEFAULT 0,
  minute_requests INTEGER NOT NULL DEFAULT 0,
  day             INTEGER NOT NULL DEFAULT 0,
  day_writes      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS agents_owner ON agents(owner_id);

CREATE TABLE IF NOT EXISTS agent_tokens (
  id           TEXT PRIMARY KEY,
  agent_id     TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  key_hash     TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS agent_tokens_agent ON agent_tokens(agent_id);
