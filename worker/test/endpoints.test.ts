import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { UNAVAILABLE } from '../lib/unavailable.ts';
import { compare, table, TABLE_FILE, type Compared } from '../scripts/endpoints.mjs';


let result: Compared;
const named = (list: { method: string; path: string }[]) => list.map((r) => `${r.method} ${r.path}`);

beforeAll(async () => {
  result = await compare();
}, 60_000);

describe('the endpoints the app calls', () => {
  it('reads every request of the app', () => {
    expect(result.requests.length).toBeGreaterThan(300);
    expect(named(result.unresolved)).toEqual([]);
  });

  it('are here, left out of the app, or out of reach', () => {
    expect(named(result.unexplained)).toEqual([]);
  });

  it('are not left out once they are here', () => {
    expect(result.stale).toEqual([]);
  });

  it('that are missing are asked about where the app would show them', () => {
    expect(result.stillShown).toEqual([]);
    expect(result.unknown).toEqual([]);
  });

  it('are the ones of the table; run `bun run endpoints` after a change', () => {
    expect(readFileSync(TABLE_FILE, 'utf8')).toBe(table(result));
  });
});

describe('the comparison', () => {
  const without = (name: keyof typeof UNAVAILABLE) => {
    const { [name]: _, ...rest } = UNAVAILABLE;
    return rest;
  };

  it('finds a missing endpoint that nothing hides', async () => {
    const found = await compare({ unavailable: without('push') });
    expect(named(found.unexplained)).toContain('GET /api/v1/push/vapid-key');
    expect(found.unknown).toEqual(['push']);
  });

  it('finds a name whose endpoint has arrived', async () => {
    const found = await compare({ arrived: [{ method: 'ALL', path: '/api/v1/import/:any' }, { method: 'ALL', path: '/api/v1/import' }, { method: 'ALL', path: '/api/v1/task-pages' }] });
    expect(found.stale).toEqual(['/api/v1/task-pages']);
  });
});
