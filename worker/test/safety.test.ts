import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('D1 & DO SQLite index audit (EXPLAIN QUERY PLAN)', () => {
  it('verifies core D1 lookups use indexes without full table scans', () => {
    const db = new DatabaseSync(':memory:');
    const sql = readFileSync(path.join(root, 'worker/migrations/0001_init.sql'), 'utf8');
    db.exec(sql);

    const queries: Array<[string, ...string[]]> = [
      ['SELECT id, email, name, role, status, created_at FROM users WHERE email = ?', 'a@example.com'],
      ['SELECT id FROM workspaces WHERE owner_id = ? AND kind = \'default\'', 'u1'],
      ['SELECT project_id, role FROM project_members WHERE user_id = ?', 'u1'],
      ['SELECT entity, entity_id, project_id FROM shared_entities WHERE entity_id IN (?)', 't1'],
      ['SELECT r2_key FROM attachment_refs WHERE owner_id = ?', 'u1'],
      ['SELECT record_json FROM encryption_keys WHERE user_id = ?', 'u1'],
    ];

    for (const [q, ...args] of queries) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${q}`).all(...args) as Array<{ detail: string }>;
      const details = plan.map((r) => r.detail).join(' | ');
      expect(details, `Expected indexed lookup for: ${q} -> got: ${details}`).toMatch(/SEARCH|USING INDEX|USING COVERING INDEX|PRIMARY KEY/);
    }
    db.close();
  });

  it('verifies DO SQLite scope tables use indexed plans for sync & entity queries', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE ops (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        op_id TEXT NOT NULL,
        entity TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        field TEXT NOT NULL,
        value TEXT NOT NULL,
        ts INTEGER NOT NULL,
        device TEXT NOT NULL,
        received_at INTEGER NOT NULL,
        UNIQUE (user_id, op_id)
      );
      CREATE INDEX ops_entity ON ops(entity_id, entity, field);
      CREATE INDEX ops_seq_device ON ops(seq, device);
      CREATE TABLE scope_fields (
        entity TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        field TEXT NOT NULL,
        value TEXT NOT NULL,
        ts INTEGER NOT NULL,
        device TEXT NOT NULL,
        PRIMARY KEY (entity, entity_id, field)
      );
      CREATE INDEX scope_fields_entity_del ON scope_fields(entity, field, value);
      CREATE INDEX scope_fields_project ON scope_fields(entity, value, entity_id) WHERE field = 'project_id';
      CREATE TABLE purges (
        seq INTEGER PRIMARY KEY,
        user_id TEXT NOT NULL,
        entity TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        purged_at INTEGER NOT NULL
      );
      CREATE INDEX purges_entity ON purges(entity_id, entity);
    `);

    const queries: Array<[string, ...(string | number)[]]> = [
      ['SELECT 1 FROM ops WHERE user_id = ? AND op_id = ? LIMIT 1', 'u1', 'op1'],
      ['SELECT 1 FROM purges WHERE entity_id = ? AND entity = ? LIMIT 1', 't1', 'task'],
      ['SELECT value, ts, device FROM scope_fields WHERE entity = ? AND entity_id = ? AND field = ?', 'task', 't1', 'title'],
      ['SELECT entity_id FROM scope_fields WHERE entity = ? AND field = ? AND value IN (?)', 'task', 'project_id', '"p1"'],
      ['SELECT seq, op_id FROM ops WHERE seq > ? ORDER BY seq LIMIT ?', 0, 100],
      ['SELECT op_id, field FROM ops WHERE entity_id = ? AND entity = ? ORDER BY ts ASC, seq ASC', 't1', 'task'],
    ];

    for (const [q, ...args] of queries) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${q}`).all(...args) as Array<{ detail: string }>;
      const details = plan.map((r) => r.detail).join(' | ');
      expect(details, `Expected indexed DO query for: ${q} -> got: ${details}`).toMatch(/SEARCH|USING INDEX|USING COVERING INDEX|PRIMARY KEY/);
    }
    db.close();
  });
});
