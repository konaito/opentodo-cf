import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Miniflare } from 'miniflare';
import type { WireOp } from '../src/types.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(root, '.cloudflare/test-rows-tmp');
const T0 = 1_700_000_000_000;

interface Measured {
  applied: number;
  rejected: string[];
  rowsRead: number;
  rowsWritten: number;
}

describe('DO SQLite rows read and written per request (workerd cursor counters)', () => {
  let mf: Miniflare;

  beforeAll(async () => {
    rmSync(tmpDir, { recursive: true, force: true });
    mkdirSync(tmpDir, { recursive: true });
    const bundleFile = path.join(tmpDir, 'harness.mjs');
    await esbuild.build({
      entryPoints: [path.join(root, 'test/fixtures/meteredUserSyncDO.ts')],
      outfile: bundleFile,
      bundle: true,
      format: 'esm',
      target: 'es2024',
      platform: 'browser',
      conditions: ['workerd', 'worker', 'browser'],
      external: ['cloudflare:*'],
    });
    mf = new Miniflare({
      modules: true,
      scriptPath: bundleFile,
      compatibilityDate: '2026-08-06',
      durableObjects: { METERED: { className: 'MeteredUserSyncDO', useSQLite: true } },
    });
    await mf.ready;
  });

  afterAll(async () => {
    if (mf) await mf.dispose();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  async function call<T>(name: string, method: string, ...args: unknown[]): Promise<T> {
    const res = await mf.dispatchFetch('http://harness/', { method: 'POST', body: JSON.stringify({ name, method, args }) });
    if (!res.ok) throw new Error(`${method} failed: ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }

  function apply(name: string, ops: WireOp[], maxOpsTotal?: number): Promise<Measured> {
    return call<Measured>(name, 'measuredApplyBatch', { userId: 'u1', ops, nowMs: Date.now(), maxOpsTotal });
  }

  function titleOps(prefix: string, count: number, from = 0): WireOp[] {
    return Array.from({ length: count }, (_, i) => ({
      id: `${prefix}${from + i}`,
      entity: 'task',
      entityId: `t${(from + i) % 500}`,
      field: 'title',
      value: 'x',
      ts: T0 + from + i,
      device: 'seed',
    }));
  }

  async function seed(name: string, count: number): Promise<void> {
    for (let i = 0; i < count; i += 1000) {
      const res = await apply(name, titleOps('seed', Math.min(1000, count - i), i));
      expect(res.applied).toBe(Math.min(1000, count - i));
    }
  }

  it('a one-op write to a DO holding 5,000 ops reads a constant number of rows', async () => {
    await seed('count-5000', 5000);
    const res = await apply('count-5000', titleOps('probe', 1), 50_000);
    expect(res.applied).toBe(1);
    expect(res.rowsRead, `rows read by one write: ${res.rowsRead}`).toBeLessThan(50);
  });

  it('still rejects ops past MAX_OPS_PER_USER exactly at the boundary', async () => {
    await seed('limit-exact', 10);
    const res = await apply('limit-exact', titleOps('over', 5), 12);
    expect(res.applied).toBe(2);
    expect(res.rejected).toEqual(['limit_ops_total', 'limit_ops_total', 'limit_ops_total']);
  });

  it('accepts a batch that lands exactly on the limit and rejects the op past it', async () => {
    await seed('limit-land', 10);
    const landing = await apply('limit-land', titleOps('land', 2), 12);
    expect(landing.applied).toBe(2);
    expect(landing.rejected).toEqual([]);

    await seed('limit-past', 10);
    const past = await apply('limit-past', titleOps('past', 3), 12);
    expect(past.applied).toBe(2);
    expect(past.rejected).toEqual(['limit_ops_total']);
  });

  it('counts live ops, not the highest seq, when ops were removed', async () => {
    await seed('limit-gaps', 10);
    await call('limit-gaps', 'deleteOpsUpTo', 5);
    const res = await apply('limit-gaps', titleOps('after-gap', 5), 8);
    expect(res.applied).toBe(3);
    expect(res.rejected).toEqual(['limit_ops_total', 'limit_ops_total']);
  });

  it('stops an agent at four fifths of the limit, whole writes only, and a person at the limit', async () => {
    await seed('limit-agent', 7);
    const asAgent = (ops: WireOp[]) => call<Measured>('limit-agent', 'measuredApplyBatch', { userId: 'u1', ops, nowMs: Date.now(), maxOpsTotal: 10, fromAgent: true, strict: true });
    expect(await asAgent(titleOps('two', 2))).toMatchObject({ applied: 0, rowsWritten: 0 });
    expect((await asAgent(titleOps('one', 1))).applied).toBe(1);
    expect(await asAgent(titleOps('more', 1))).toMatchObject({ applied: 0, rowsWritten: 0 });
    expect(await apply('limit-agent', titleOps('person', 3), 10)).toMatchObject({ applied: 2, rejected: ['limit_ops_total'] });
  });

  it('writes at most 10 rows for one new op (ops, scope_fields, sync_events and their indexes)', async () => {
    const res = await apply('write-amp', [
      { id: 'w1', entity: 'task', entityId: 'tw', field: 'title', value: 'x', ts: T0, device: 'devA' },
    ]);
    expect(res.applied).toBe(1);
    expect(res.rowsWritten, `rows written by one op: ${res.rowsWritten}`).toBeLessThanOrEqual(10);
  });

  it('a latest_docs pull reads a constant number of rows per doc even after many edits from another device', async () => {
    const doc = (id: string, device: string, i: number): WireOp => ({
      id,
      entity: 'note',
      entityId: 'n1',
      field: 'notes_doc',
      value: `v${i}`,
      ts: T0 + i,
      device,
    });
    expect((await apply('doc-max', [doc('b0', 'devB', 0)])).applied).toBe(1);
    for (let i = 1; i <= 2000; i += 1000) {
      const batch = Array.from({ length: 1000 }, (_, j) => doc(`c${i + j}`, 'devC', i + j));
      expect((await apply('doc-max', batch)).applied).toBe(1000);
    }
    const res = await call<{ ops: number; rowsRead: number }>('doc-max', 'measuredPull', 0, 'devA', 1, true);
    expect(res.ops).toBe(1);
    expect(res.rowsRead, `rows read by a one-event latest_docs pull: ${res.rowsRead}`).toBeLessThan(50);
  });

  it('one page for an agent reads rows for the tasks it looks at, not for every task', async () => {
    const page = { entity: 'task', over: 'created_at', examine: 50, limit: 50, absent: ['deleted_at', 'completed_at'], fields: ['title', 'priority'] };
    const add = (from: number, count: number) =>
      apply(
        'scan',
        Array.from({ length: count }, (_, i) => from + i).flatMap((n) =>
          Object.entries({ title: 'x', priority: 1, created_at: T0 + Math.floor(n / 10), completed_at: n % 2 ? null : 1 }).map(([field, value]) => ({ id: `${field}${n}`, entity: 'task', entityId: `t${n}`, field, value, ts: T0, device: 'seed' })),
        ),
      );
    await add(0, 200);
    const small = await call<{ found: number; next: { value: string; row: number }; rowsRead: number }>('scan', 'measuredScan', page);
    for (let n = 200; n < 2200; n += 200) await add(n, 200);
    const large = await call<{ found: number; next: { value: string; row: number }; rowsRead: number }>('scan', 'measuredScan', page);
    const deep = await call<{ rowsRead: number }>('scan', 'measuredScan', { ...page, before: large.next });
    const urgent = await call<{ rowsRead: number }>('scan', 'measuredScan', { ...page, over: 'priority', value: '1', before: large.next });
    expect([small.found, large.found]).toEqual([25, 25]);
    expect(large.rowsRead).toBe(small.rowsRead);
    for (const { rowsRead } of [large, deep, urgent]) expect(rowsRead).toBeLessThanOrEqual(50 * 7);
  });
});
