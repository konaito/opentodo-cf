import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initScopeTables } from '../src/do/scopeStorage.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('D1 & DO SQLite index audit (EXPLAIN QUERY PLAN)', () => {
  it('verifies core D1 lookups use indexes without full table scans', () => {
    const db = new DatabaseSync(':memory:');
    for (const file of ['0001_init.sql', '0002_agents.sql']) db.exec(readFileSync(path.join(root, 'worker/db/migrations', file), 'utf8'));

    const queries: Array<[string, ...string[]]> = [
      ['SELECT id, email, name, role, status, created_at FROM users WHERE email = ?', 'a@example.com'],
      ['SELECT id FROM workspaces WHERE owner_id = ? AND kind = \'default\'', 'u1'],
      ['SELECT project_id, role FROM project_members WHERE user_id = ?', 'u1'],
      ['SELECT entity, entity_id, project_id FROM shared_entities WHERE entity_id IN (?)', 't1'],
      ['SELECT r2_key FROM attachment_refs WHERE owner_id = ?', 'u1'],
      ['SELECT record_json FROM encryption_keys WHERE user_id = ?', 'u1'],
      ['SELECT id FROM agents WHERE owner_id = ? AND deleted_at IS NULL', 'u1'],
      ['SELECT id FROM agent_tokens WHERE agent_id = ?', 'a1'],
      ['SELECT t.id FROM agent_tokens t JOIN agents a ON a.id = t.agent_id JOIN users u ON u.id = a.owner_id LEFT JOIN encryption_keys e ON e.user_id = a.owner_id WHERE t.key_hash = ? AND t.expires_at > 0', 'h1'],
      ['UPDATE agents SET minute = 1 WHERE id = ? AND (minute < 1 OR minute_requests < 60)', 'a1'],
    ];

    for (const [q, ...args] of queries) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${q}`).all(...args) as Array<{ detail: string }>;
      const details = plan.map((r) => r.detail).join(' | ');
      expect(details, `Expected indexed lookup for: ${q} -> got: ${details}`).toMatch(/SEARCH/);
      expect(details, `Expected no full scan for: ${q} -> got: ${details}`).not.toMatch(/(^|\| )SCAN /);
    }
    db.close();
  });

  it('verifies DO SQLite scope tables use indexed plans for sync & entity queries', () => {
    const db = new DatabaseSync(':memory:');
    initScopeTables({ exec: (query: string) => db.exec(query) } as unknown as SqlStorage);

    const queries: Array<[string, ...(string | number)[]]> = [
      ['SELECT 1 FROM ops WHERE user_id = ? AND op_id = ? LIMIT 1', 'u1', 'op1'],
      ['SELECT 1 FROM purges WHERE entity_id = ? AND entity = ? LIMIT 1', 't1', 'task'],
      ['SELECT value, ts, device FROM scope_fields WHERE entity = ? AND entity_id = ? AND field = ?', 'task', 't1', 'title'],
      ['SELECT entity_id FROM scope_fields WHERE entity = ? AND field = ? AND value IN (?)', 'task', 'project_id', '"p1"'],
      ['SELECT seq, op_id FROM ops WHERE seq > ? ORDER BY seq LIMIT ?', 0, 100],
      ['SELECT op_id, field FROM ops WHERE entity_id = ? AND entity = ? ORDER BY ts ASC, seq ASC', 't1', 'task'],
      ['SELECT COALESCE(MAX(seq), 0) AS m FROM ops'],
      ['SELECT MAX(seq) AS m FROM ops WHERE entity_id = ? AND entity = ? AND field = ? AND device = ?', 'n1', 'note', 'notes_doc', 'd1'],
      ['DELETE FROM ops WHERE entity = ? AND entity_id = ?', 'task', 't1'],
      ['SELECT rowid, entity_id, value FROM scope_fields WHERE entity = ? AND field = ? AND (value, rowid) < (?, ?) ORDER BY value DESC, rowid DESC LIMIT ?', 'task', 'created_at', '1', 1, 10],
      ['SELECT rowid, entity_id, value FROM scope_fields WHERE entity = ? AND field = ? AND value = ? AND rowid < ? ORDER BY rowid DESC LIMIT ?', 'task', 'priority', '1', 1, 10],
      ["SELECT op_id FROM ops WHERE entity_id = ? AND entity = ? AND field = 'created_at' AND device = ? LIMIT 1", 't1', 'task', 'agent:a'],
    ];

    for (const [q, ...args] of queries) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${q}`).all(...args) as Array<{ detail: string }>;
      const details = plan.map((r) => r.detail).join(' | ');
      expect(details, `Expected indexed DO query for: ${q} -> got: ${details}`).toMatch(/SEARCH/);
      expect(details, `Expected no full scan for: ${q} -> got: ${details}`).not.toMatch(/(^|\| )SCAN /);
      if (q.includes('rowid DESC')) expect(details).not.toMatch(/TEMP B-TREE/);
    }
    const docMax = db
      .prepare(`EXPLAIN QUERY PLAN SELECT MAX(seq) AS m FROM ops WHERE entity_id = ? AND entity = ? AND field = ? AND device = ?`)
      .all('n1', 'note', 'notes_doc', 'd1') as Array<{ detail: string }>;
    expect(docMax.map((r) => r.detail).join(' | ')).toMatch(/device=\?/);
    db.close();
  });
});
