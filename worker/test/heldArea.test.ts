import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { startWorker, type TestWorker } from './fixtures/startWorker.ts';
import { loadWebClient, type HeldOp, type WebClient } from './fixtures/webClient.mjs';

let worker: TestWorker;
let jwt: string;
let screen: WebClient;
const nodeFetch = globalThis.fetch;

async function storedOps(entityId: string): Promise<HeldOp[]> {
  const { json } = await worker.call('/api/v1/sync', { jwt, body: { device: `reader-${crypto.randomUUID()}`, cursor: 0, ops: [] } });
  return json.ops.filter((o: HeldOp) => o.entityId === entityId);
}

beforeAll(async () => {
  worker = await startWorker('held-area', {}, { task: ['area_id'] });
  jwt = await worker.person('alice@example.com');
  await worker.call('/api/v1/me', { jwt });
  screen = await loadWebClient(async (pathname, init) => {
    const res = await worker.call(pathname, { jwt, method: init?.method, text: init?.body as string | undefined });
    return new Response(res.status === 204 ? null : res.text, { status: res.status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterAll(async () => {
  vi.useRealTimers();
  globalThis.fetch = nodeFetch;
  await worker?.stop();
});

it('an older Worker holds only the area of a task, and gets it once it knows area_id', async () => {
  await screen.mutate('project', 'site', { name: 'Website' });
  await screen.mutate('project', 'sales', { name: 'Sales', flow_mode: 'area' });
  await screen.mutate('task', 'quote', { title: 'Send the quote', project_id: 'site', area_id: 'sales' });
  await screen.syncNow();

  expect((await screen.held()).map((o) => [o.entityId, o.field, o.value])).toEqual([['quote', 'area_id', 'sales']]);
  expect((await storedOps('quote')).map((o) => o.field).sort()).toEqual(['project_id', 'title']);
  expect(await screen.task('quote')).toMatchObject({ project_id: 'site', area_id: 'sales' });

  await worker.deployWithFields({});
  vi.setSystemTime(Date.now() + 60_000);
  await screen.syncNow();

  expect(await screen.held()).toEqual([]);
  expect((await storedOps('quote')).find((o) => o.field === 'area_id')).toMatchObject({ value: 'sales' });
  expect(await screen.task('quote')).toMatchObject({ project_id: 'site', area_id: 'sales' });
}, 30_000);
