import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { startWorker, type TestWorker } from './fixtures/startWorker.ts';
import { loadWebClient, type HeldOp, type WebClient } from './fixtures/webClient.mjs';

const FIELD = 'a_later_field';
const RETRY_MS = 60_000;

let worker: TestWorker;
let jwt: string;
let screen: WebClient;
let sent: HeldOp[][] = [];
const nodeFetch = globalThis.fetch;

async function storedOps(entityId: string): Promise<HeldOp[]> {
  const { json } = await worker.call('/api/v1/sync', { jwt, body: { device: `reader-${crypto.randomUUID()}`, cursor: 0, ops: [] } });
  expect(json.hasMore).toBe(false);
  return json.ops.filter((o: HeldOp) => o.entityId === entityId);
}

async function syncAfter(ms: number): Promise<HeldOp[]> {
  vi.setSystemTime(Date.now() + ms);
  sent = [];
  await screen.syncNow();
  return sent.flat();
}

beforeAll(async () => {
  worker = await startWorker('held-change');
  jwt = await worker.person('alice@example.com');
  await worker.call('/api/v1/me', { jwt });
  screen = await loadWebClient(async (pathname, init) => {
    const text = init?.body as string | undefined;
    if (pathname === '/api/v1/sync') sent.push(JSON.parse(text!).ops);
    const res = await worker.call(pathname, { jwt, method: init?.method, text });
    return new Response(res.status === 204 ? null : res.text, { status: res.status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterAll(async () => {
  vi.useRealTimers();
  globalThis.fetch = nodeFetch;
  await worker?.stop();
});

it('a new screen keeps a change the old Worker does not know, and delivers it once the Worker is newer', async () => {
  await screen.mutate('task', 'held', { title: 'Written before', [FIELD]: 'first' });
  await screen.mutate('task', 'other', { title: 'Not stopped' });
  await screen.syncNow();

  expect((await screen.held()).map((o) => [o.field, o.value])).toEqual([[FIELD, 'first']]);
  expect(await screen.queued()).toBe(0);
  expect(await screen.task('held')).toMatchObject({ title: 'Written before', [FIELD]: 'first' });
  expect(screen.syncSnapshot()).toMatchObject({ state: 'error', pending: 1, rejected: null });
  expect((await storedOps('held')).map((o) => o.field)).toEqual(['title']);
  expect((await storedOps('other')).map((o) => o.value)).toEqual(['Not stopped']);

  for (const value of ['second', 'third']) {
    await screen.mutate('task', 'held', { [FIELD]: value });
    expect((await syncAfter(1000)).map((o) => o.value)).toEqual([value]);
  }

  expect(await syncAfter(RETRY_MS / 2)).toEqual([]);
  expect((await syncAfter(RETRY_MS / 2)).map((o) => o.value)).toEqual(['third']);
  expect(sent).toHaveLength(1);
  expect(await syncAfter(RETRY_MS / 2)).toEqual([]);
  const held = await screen.held();
  expect(held.map((o) => o.value)).toEqual(['third']);

  await worker.deployWithFields({ task: { [FIELD]: 'string|null' } });
  expect((await storedOps('held')).map((o) => o.field)).toEqual(['title']);

  expect((await syncAfter(RETRY_MS / 2)).map((o) => o.id)).toEqual([held[0].id]);
  expect(await screen.held()).toEqual([]);
  expect(await screen.task('held')).toMatchObject({ title: 'Written before', [FIELD]: 'third' });
  expect(screen.syncSnapshot()).toMatchObject({ state: 'idle', pending: 0, error: null });
  expect((await storedOps('held')).find((o) => o.field === FIELD)).toMatchObject({ id: held[0].id, value: 'third', ts: held[0].ts });
  expect(await syncAfter(RETRY_MS)).toEqual([]);
}, 30_000);
