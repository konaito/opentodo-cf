import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { startWorker, type TestWorker } from './fixtures/startWorker.ts';

const AGENT_CLIENT = 'agents.access';
const MOST = 5_000;
const T0 = 1_700_000_000_000;

let worker: TestWorker;
let person: string;
let service: string;
let key: string;
let ops: object[] = [];
let run = 0;

vi.setConfig({ testTimeout: 60_000 });

const put = (entity: 'task' | 'project', id: string, fields: Record<string, unknown>) => {
  for (const [field, value] of Object.entries({ created_at: T0, ...fields })) ops.push({ id: `${run}-${id}-${field}`, entity, entityId: id, field, value, ts: T0, device: 'screen' });
};

async function send() {
  for (let i = 0; i < ops.length; i += 1000) {
    const { json } = await worker.call('/api/v1/sync', { jwt: person, body: { device: 'screen', cursor: 0, push_only: true, ops: ops.slice(i, i + 1000) } });
    expect(json.rejected).toEqual([]);
  }
  ops = [];
}

async function read(path: string) {
  const answer = await worker.call(`/api/v1/agent/${path}`, { jwt: service, key });
  expect(answer.status).toBe(200);
  const rows = Number(answer.headers.get('X-Rows-Read'));
  expect(rows).toBeGreaterThan(0);
  return { rows, found: (answer.json.tasks ?? answer.json.projects) as Array<{ id: string; area_id: string | null; kind?: string }>, next: answer.json.next as string | null };
}

async function readAll(query: string) {
  const pages = [await read(query)];
  while (pages.at(-1)!.next !== null) pages.push(await read(`${query}&cursor=${pages.at(-1)!.next}`));
  return { found: pages.flatMap((page) => page.found), most: Math.max(...pages.map((page) => page.rows)), pages: pages.length };
}

const report = (what: string, numbers: object) => console.log(`rows: ${what} ${JSON.stringify(numbers)}`);

beforeAll(async () => {
  worker = await startWorker('agent-area-rows', { AGENT_CLIENT_IDS: AGENT_CLIENT }, undefined, 'worker/test/fixtures/meteredWorker.ts');
  service = await worker.service(AGENT_CLIENT);
}, 60_000);

afterAll(async () => {
  await worker?.stop();
});

beforeEach(async () => {
  run++;
  ops = [];
  person = await worker.person(`person${run}@example.com`);
  await worker.call('/api/v1/me', { jwt: person });
  const { id } = (await worker.call('/api/v1/agents', { jwt: person, body: { name: 'Night watch' } })).json;
  key = (await worker.call(`/api/v1/agents/${id}/tokens`, { jwt: person, body: { name: 'cron' } })).json.secret;
  await worker.db.prepare('UPDATE agents SET minute = 1e9, minute_requests = -1e6 WHERE id = ?1').bind(id).run();
});

it('a list without areas reads as many rows for tasks without a project as before, and one more for area_id', async () => {
  for (let n = 0; n < 150; n++) put('task', `t${n}`, { title: 'x', priority: 4 });
  await send();
  const { rows, found } = await read('tasks?limit=100');
  report('100 tasks without a project', { rows });
  expect(found.length).toBe(100);
  expect(rows).toBeLessThanOrEqual(150 + 1400 + 100);
});

it('a list reads each project of the page once, and no more for ten times the tasks or projects', async () => {
  const add = (from: number, to: number) => {
    for (let n = from; n < to; n++) {
      if (n % 10 === 0) put('project', `p${n}`, { name: 'x', flow_mode: '', parent_id: null });
      put('task', `t${n}`, { title: 'x', priority: 1, project_id: `p${n - (n % 10)}`, area_id: 'area' });
    }
  };
  put('project', 'area', { name: 'Accounting', flow_mode: 'area', parent_id: null });
  add(0, 200);
  await send();
  const lists = ['tasks?limit=100', 'tasks?limit=100&urgent=true', 'tasks?limit=100&area_id=area', 'projects?limit=10'];
  const measure = async () => Promise.resolve(lists.reduce(async (all, path) => [...(await all), (await read(path)).rows], Promise.resolve([] as number[])));
  const small = await measure();
  add(200, 2000);
  await send();
  const large = await measure();
  report('100 tasks of 10 projects, with an area', Object.fromEntries(lists.map((path, i) => [path, [small[i], large[i]]])));
  expect(large.slice(0, 3)).toEqual(small.slice(0, 3));
  expect(large[3]).toBeLessThanOrEqual(201 + 10 * 8);
  expect(large[0]).toBeLessThanOrEqual(201 + 100 * 17 + 12 * 6);
  expect(large[2]).toBeLessThanOrEqual(100 * 18 + 12 * 6);
});

it('a page ends early rather than reading more than 200 parents or 200 projects, and is right about every task', async () => {
  put('project', 'area', { name: 'Accounting', flow_mode: 'area', parent_id: null });
  for (let n = 0; n < 100; n++) {
    for (let level = 0; level < 6; level++) put('project', `p${n}-${level}`, { name: 'x', flow_mode: '', parent_id: level ? `p${n}-${level - 1}` : n % 2 ? 'area' : null });
    put('task', `in-${n}`, { title: 'x', project_id: `p${n}-5` });
  }
  await send();
  const nested = await readAll('tasks?limit=100');
  expect(nested.found.map(({ id, area_id }) => [id, area_id]).sort()).toEqual(Array.from({ length: 100 }, (_, n) => [`in-${n}`, n % 2 ? 'area' : null]).sort());
  expect(nested.pages).toBeGreaterThan(1);

  for (let n = 0; n < 100; n++) {
    for (let level = 0; level < 5; level++) put('task', `s${n}-${level}`, { title: 'x', priority: level === 4 ? 1 : 4, completed_at: null, parent_id: level ? `s${n}-${level - 1}` : null, area_id: level ? null : 'area' });
  }
  await send();
  const deep = await readAll('tasks?limit=100&urgent=true');
  expect(deep.found.map(({ id, area_id }) => [id, area_id]).sort()).toEqual(Array.from({ length: 100 }, (_, n) => [`s${n}-4`, 'area']).sort());
  expect(deep.pages).toBeGreaterThan(1);
  report('past the caps, the most of one request', { projects: nested.most, parents: deep.most });
  expect(nested.most).toBeLessThanOrEqual(MOST);
  expect(deep.most).toBeLessThanOrEqual(MOST);
});

it('says which projects are areas within the same cap', async () => {
  for (let n = 0; n < 60; n++) {
    for (let level = 0; level < 10; level++) put('project', `p${n}-${level}`, { name: `${level}`, flow_mode: level === 9 ? 'area' : '', parent_id: level ? `p${n}-${level - 1}` : null });
    put('project', `a${n}`, { name: '99', flow_mode: 'area', parent_id: null });
  }
  await send();
  const { found, most } = await readAll('projects?limit=100');
  report('projects', { most });
  expect(new Set(found.map(({ id }) => id)).size).toBe(660);
  expect(found.length).toBe(660);
  expect(found.filter(({ kind }) => kind === 'area').map(({ id }) => id).sort()).toEqual(Array.from({ length: 60 }, (_, n) => `a${n}`).sort());
  expect(most).toBeLessThanOrEqual(MOST);
});

it('looks at no more than 200 tasks of an area, and refuses one with more than 200 projects below it', async () => {
  put('project', 'area', { name: 'Accounting', flow_mode: 'area', parent_id: null });
  for (let n = 0; n < 200; n++) put('project', `p${n}`, { name: 'x', parent_id: 'area' });
  for (let n = 0; n < 600; n++) put('task', `t${n}`, { title: 'x', project_id: `p${n % 200}`, completed_at: n < 500 ? 1 : null });
  await send();
  const { found, most, pages } = await readAll('tasks?limit=100&area_id=area');
  report('200 projects below an area', { most, pages });
  expect(found.length).toBe(100);
  expect(pages).toBeGreaterThanOrEqual(3);
  expect(most).toBeLessThanOrEqual(MOST);
  put('project', 'p200', { name: 'x', parent_id: 'area' });
  await send();
  expect((await worker.call('/api/v1/agent/tasks?area_id=area', { jwt: service, key })).status).toBe(400);
});

it('stays within its rows for projects and tasks nested a thousand deep, which are in no area past 64 levels', async () => {
  put('project', 'area', { name: 'Accounting', flow_mode: 'area', parent_id: null });
  for (let n = 0; n < 1000; n++) {
    put('project', `d${n}`, { name: `${n}`, flow_mode: n === 999 ? 'area' : '', parent_id: n ? `d${n - 1}` : 'area' });
    put('task', `n${n}`, { title: 'x', priority: n === 999 ? 1 : 4, project_id: n ? null : 'area', parent_id: n ? `n${n - 1}` : null });
  }
  put('task', 'shallow', { title: 'x', project_id: 'd62' });
  put('task', 'deep', { title: 'x', project_id: 'd63' });
  await send();

  const measured: Record<string, number> = {};
  const one = async (path: string, options: object = {}) => {
    const answer = await worker.call(`/api/v1/agent/${path}`, { jwt: service, key, ...options });
    measured[`${path} ${JSON.stringify(options)}`] = Number(answer.headers.get('X-Rows-Read'));
    return answer;
  };
  expect((await one('tasks/shallow')).json.area_id).toBe('area');
  expect((await one('tasks/deep')).json.area_id).toBeNull();
  expect((await one('tasks/n63')).json.area_id).toBe('area');
  expect((await one('tasks/n64')).json.area_id).toBeNull();
  expect((await one('tasks/n999')).json.area_id).toBeNull();
  expect((await one('tasks?urgent=true')).json.tasks).toMatchObject([{ id: 'n999', area_id: null }]);
  expect((await one('tasks?area_id=d999')).status).toBe(400);
  expect((await one('tasks', { body: { title: 'x', area_id: 'd999' } })).status).toBe(400);
  expect((await one('tasks', { body: { title: 'x', area_id: 'area', project_id: 'd999' } })).status).toBe(201);
  const inside = (await readAll('tasks?limit=100')).found.filter(({ area_id }) => area_id === 'area').map(({ id }) => id);
  const filtered = await readAll('tasks?limit=100&area_id=area');
  expect(filtered.found.map(({ id }) => id).sort()).toEqual(inside.sort());
  const projects = await readAll('projects?limit=100');
  expect(projects.found.filter(({ kind }) => kind === 'area').map(({ id }) => id)).toEqual(['area']);
  expect(projects.found.length).toBe(1001);
  const tasks = await readAll('tasks?limit=100');
  expect(new Set(tasks.found.map(({ id }) => id)).size).toBe(tasks.found.length);
  report('a thousand levels', { list: tasks.most, filtered: filtered.most, projects: projects.most, ...measured });
  for (const [path, rows] of Object.entries({ ...measured, list: tasks.most, filtered: filtered.most, projects: projects.most })) expect([path, rows <= MOST]).toEqual([path, true]);
});
