CREATE TABLE IF NOT EXISTS users (
  id                 TEXT PRIMARY KEY,
  email              TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name               TEXT NOT NULL DEFAULT '',
  role               TEXT NOT NULL DEFAULT 'member',
  status             TEXT NOT NULL DEFAULT 'active',
  storage_used_bytes INTEGER NOT NULL DEFAULT 0,
  ops_count          INTEGER NOT NULL DEFAULT 0,
  created_at         INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL DEFAULT 'created' CHECK (kind IN ('default','created')),
  owner_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  icon          TEXT NOT NULL DEFAULT '',
  color         TEXT NOT NULL DEFAULT '',
  features_json TEXT NOT NULL DEFAULT '{}',
  created_at    INTEGER NOT NULL,
  deleted_at    INTEGER
);
CREATE INDEX IF NOT EXISTS workspaces_owner ON workspaces(owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS workspaces_one_default ON workspaces(owner_id) WHERE kind = 'default';

CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK (role IN ('owner','admin','member')),
  added_by     TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS workspace_members_user ON workspace_members(user_id);

CREATE TABLE IF NOT EXISTS groups (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  deleted_at   INTEGER
);
CREATE INDEX IF NOT EXISTS groups_workspace ON groups(workspace_id);

CREATE TABLE IF NOT EXISTS group_members (
  group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_members_user ON group_members(user_id);

CREATE TABLE IF NOT EXISTS project_scopes (
  project_id TEXT PRIMARY KEY,
  owner_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS project_scopes_owner ON project_scopes(owner_id);

CREATE TABLE IF NOT EXISTS project_members (
  project_id   TEXT NOT NULL,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK (role IN ('owner','admin','editor','viewer')),
  added_by     TEXT NOT NULL DEFAULT '',
  via          TEXT NOT NULL DEFAULT '',
  backfill     INTEGER NOT NULL DEFAULT 0,
  backfill_seq INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX IF NOT EXISTS project_members_user ON project_members(user_id);

CREATE TABLE IF NOT EXISTS project_grants (
  project_id   TEXT NOT NULL,
  subject_kind TEXT NOT NULL CHECK (subject_kind IN ('user','group')),
  subject_id   TEXT NOT NULL,
  role         TEXT NOT NULL CHECK (role IN ('owner','admin','editor','viewer')),
  added_by     TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (project_id, subject_kind, subject_id)
);
CREATE INDEX IF NOT EXISTS project_grants_subject ON project_grants(subject_kind, subject_id);

CREATE TABLE IF NOT EXISTS encryption_keys (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  record_json TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS attachment_refs (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope_id    TEXT NOT NULL,
  size        INTEGER NOT NULL,
  sha256      TEXT NOT NULL,
  r2_key      TEXT NOT NULL,
  uploaded_at INTEGER
);
CREATE INDEX IF NOT EXISTS attachment_refs_owner ON attachment_refs(owner_id);
CREATE INDEX IF NOT EXISTS attachment_refs_scope ON attachment_refs(scope_id);

CREATE TABLE IF NOT EXISTS shared_entities (
  entity     TEXT NOT NULL,
  entity_id  TEXT NOT NULL,
  project_id TEXT NOT NULL,
  PRIMARY KEY (entity, entity_id)
);
CREATE INDEX IF NOT EXISTS shared_entities_project ON shared_entities(project_id);
CREATE INDEX IF NOT EXISTS shared_entities_entity_id ON shared_entities(entity_id);
