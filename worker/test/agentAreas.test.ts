import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startWorker, type TestWorker } from './fixtures/startWorker.ts';

const AGENT_CLIENT = 'agents.access';

let worker: TestWorker;
let alice: string;
let bob: string;
let service: string;
let agent: { id: string; key: string };

const asAlice = (path: string, more: Record<string, unknown> = {}) => worker.call(path, { jwt: alice, ...more });
const asAgent = (path: string, more: Record<string, unknown> = {}, key = agent.key) => worker.call(`/api/v1/agent/${path}`, { jwt: service, key, ...more });

async function newAgent(name: string, jwt = alice) {
  const { id } = (await worker.call('/api/v1/agents', { jwt, body: { name } })).json;
  const minted = await worker.call(`/api/v1/agents/${id}/tokens`, { jwt, body: { name: 'cron' } });
  expect(minted.status).toBe(201);
  await worker.db.prepare('UPDATE agents SET minute = 1e9, minute_requests = -1e6, day = 1e6, day_writes = -1e6 WHERE id = ?1').bind(id).run();
  return { id: id as string, key: minted.json.secret as string };
}

async function make(kind: 'tasks' | 'projects', fields: Record<string, unknown>, jwt = alice): Promise<string> {
  const made = await worker.call(`/api/v1/${kind}`, { jwt, body: { ...(kind === 'tasks' ? { title: 'Task' } : { name: 'Project' }), ...fields } });
  expect(made.status).toBe(201);
  return made.json.id;
}

const makeArea = (fields: Record<string, unknown> = {}, jwt = alice) => make('projects', { name: 'Accounting', flow_mode: 'area', ...fields }, jwt);
const set = (kind: 'tasks' | 'projects', id: string, fields: Record<string, unknown>) => asAlice(`/api/v1/${kind}/${id}`, { method: 'PATCH', body: fields });

async function pages(query: string, limit: number, key = agent.key): Promise<Array<{ id: string; area_id: string | null }>[]> {
  const read = [];
  let next: string | null = '';
  while (next !== null) {
    const page: any = await asAgent(`tasks?${query}&limit=${limit}${next && `&cursor=${next}`}`, {}, key);
    expect([page.status, page.text.slice(0, 200)]).toEqual([200, expect.any(String)]);
    expect(page.json.tasks.length).toBeLessThanOrEqual(limit);
    read.push(page.json.tasks);
    next = page.json.next;
    if (read.length > 200) throw new Error('the pages do not end');
  }
  return read;
}

const ids = (read: Array<{ id: string }>[]) => read.flat().map(({ id }) => id);

async function expectSameAsReading(area: string, expected: string[], key = agent.key) {
  const everything = (await pages('', 100, key)).flat();
  expect(everything.filter((task) => task.area_id === area).map(({ id }) => id).sort()).toEqual([...expected].sort());
  const lists = await Promise.all([1, 3, 100].map((limit) => pages(`area_id=${area}`, limit, key)));
  for (const list of lists) expect(ids(list).sort()).toEqual([...expected].sort());
}

beforeAll(async () => {
  worker = await startWorker('agent-areas', { AGENT_CLIENT_IDS: AGENT_CLIENT });
  service = await worker.service(AGENT_CLIENT);
}, 60_000);

afterAll(async () => {
  await worker?.stop();
});

let run = 0;
beforeEach(async () => {
  run++;
  alice = await worker.person(`alice${run}@example.com`);
  bob = await worker.person(`bob${run}@example.com`);
  await worker.call('/api/v1/me', { jwt: alice });
  await worker.call('/api/v1/me', { jwt: bob });
  agent = await newAgent('Night watch');
});

vi.setConfig({ testTimeout: 60_000 });

describe('which projects are areas', () => {
  it('says so in the list of projects, for a top-level one only', async () => {
    const area = await makeArea();
    const below = await make('projects', { parent_id: area });
    const project = await make('projects', { flow_mode: 'sequential' });
    const inner = await makeArea({ parent_id: project });
    const archived = await makeArea({ archived: true });
    const orphan = await makeArea({ parent_id: archived });
    const kinds = Object.fromEntries((await asAgent('projects')).json.projects.map((row: { id: string; kind: string }) => [row.id, row.kind]));
    expect(kinds).toEqual({ [area]: 'area', [below]: 'project', [project]: 'project', [inner]: 'project', [orphan]: 'area' });
  });
});

describe('the tasks of an area', () => {
  it('are found by area_id, those of a project too, each once and on every page size', async () => {
    const area = await makeArea();
    const other = await makeArea();
    const below = await make('projects', { parent_id: area });
    const deeper = await make('projects', { parent_id: below });
    const project = await make('projects', {});
    const inside = [
      await make('tasks', { project_id: area }),
      await make('tasks', { project_id: area, area_id: area }),
      await make('tasks', { project_id: below, area_id: other }),
      await make('tasks', { project_id: deeper }),
      await make('tasks', { project_id: project, area_id: area }),
      await make('tasks', { area_id: area }),
    ];
    await make('tasks', {});
    await make('tasks', { project_id: project });
    await make('tasks', { project_id: project, area_id: other });
    await make('tasks', { project_id: other, area_id: area });
    await make('tasks', { project_id: area, completed_at: 1 });
    const deleted = await make('tasks', { project_id: project, area_id: area });
    await asAlice(`/api/v1/tasks/${deleted}`, { method: 'DELETE' });
    await expectSameAsReading(area, inside);

    expect(ids(await pages(`area_id=${area}&project_id=${project}`, 1))).toEqual([inside[4]]);
    expect(ids(await pages(`area_id=${area}&project_id=${other}`, 1))).toEqual([]);
    expect(ids(await pages(`area_id=${area}&project_id=${below}`, 1))).toEqual([inside[2]]);
    await set('tasks', inside[3], { priority: 1 });
    expect(ids(await pages(`area_id=${area}&urgent=true`, 1))).toEqual([inside[3]]);
  });

  it('include subtasks, which follow a parent that is not in the Trash', async () => {
    const area = await makeArea();
    const other = await makeArea();
    const project = await make('projects', {});
    const top = await make('tasks', { project_id: project, area_id: area });
    const child = await make('tasks', { project_id: project, parent_id: top });
    const grandchild = await make('tasks', { project_id: project, parent_id: child, area_id: other });
    const own = await make('tasks', { project_id: area });
    const under = await make('tasks', { project_id: area, parent_id: own });
    const loose = await make('tasks', { parent_id: under });
    const elsewhere = await make('tasks', { project_id: other, parent_id: top });
    const belowElsewhere = await make('tasks', { project_id: project, parent_id: elsewhere });
    await expectSameAsReading(area, [top, child, grandchild, own, under, loose]);
    await expectSameAsReading(other, [elsewhere, belowElsewhere]);

    await set('tasks', top, { completed_at: 1 });
    await expectSameAsReading(area, [child, grandchild, own, under, loose]);
    expect((await asAgent(`tasks/${top}`)).json.area_id).toBe(area);
    expect((await asAgent(`tasks/${grandchild}`)).json.area_id).toBe(area);

    await set('tasks', child, { deleted_at: Date.now() });
    await expectSameAsReading(area, [own, under, loose]);
    await expectSameAsReading(other, [grandchild, elsewhere, belowElsewhere]);
    expect((await asAgent(`tasks/${grandchild}`)).json.area_id).toBe(other);
  });

  it('are all found once when one request stops in the middle of a long tree of subtasks', async () => {
    const area = await makeArea();
    const project = await make('projects', {});
    const ts = Date.now();
    const tree: string[] = [];
    const ops: object[] = [];
    const add = (id: string, fields: Record<string, unknown>) => {
      tree.push(id);
      for (const [field, value] of Object.entries({ title: id, created_at: ts, project_id: project, ...fields })) ops.push({ id: `${id}-${field}`, entity: 'task', entityId: id, field, value, ts, device: 'screen' });
    };
    const name = (n: number) => `r${run}-${n}`;
    add(name(0), { area_id: area });
    for (let n = 1; n < 460; n++) add(name(n), { parent_id: n < 30 ? name(n - 1) : name(n % 30) });
    for (let i = 0; i < ops.length; i += 500) expect((await worker.call('/api/v1/sync', { jwt: alice, body: { device: 'screen', cursor: 0, ops: ops.slice(i, i + 500) } })).json.rejected).toEqual([]);
    for (const n of [0, 5, 29]) await set('tasks', name(n), { completed_at: 1 });
    const open = tree.filter((id) => ![0, 5, 29].map(name).includes(id));

    for (const limit of [7, 100]) {
      const read = ids(await pages(`area_id=${area}`, limit));
      expect([read.length, new Set(read)]).toEqual([open.length, new Set(open)]);
    }
    expect((await pages('', 100)).flat().every((task) => task.area_id === area)).toBe(true);
    const done = open.slice(0, 300).map((id) => ({ id: `${id}-done`, entity: 'task', entityId: id, field: 'completed_at', value: 1, ts, device: 'screen' }));
    expect((await worker.call('/api/v1/sync', { jwt: alice, body: { device: 'screen', cursor: 0, ops: done } })).json.rejected).toEqual([]);
    const read = await pages(`area_id=${area}`, 100);
    expect(ids(read).sort()).toEqual(open.slice(300).sort());
    expect(read.length).toBeGreaterThan(2);
  });

  it('are listed like others when their project is archived or in the Trash', async () => {
    const area = await makeArea();
    const project = await make('projects', {});
    const both = await make('tasks', { project_id: project, area_id: area });
    const below = await make('projects', { parent_id: area });
    const only = await make('tasks', { project_id: below });
    await expectSameAsReading(area, [both, only]);
    for (const fields of [{ archived: true }, { archived: false, deleted_at: Date.now() }]) {
      await set('projects', project, fields);
      await set('projects', below, fields);
      expect(ids(await pages('', 100)).sort()).toEqual([both, only].sort());
      await expectSameAsReading(area, [both]);
      expect((await asAgent(`tasks/${only}`)).json).toMatchObject({ project_id: below, area_id: null });
    }
    await set('projects', area, { archived: true });
    expect((await asAgent(`tasks/${both}`)).json).toMatchObject({ project_id: project, area_id: null });
    expect((await asAgent(`tasks?area_id=${area}`)).status).toBe(400);
  });

  it('cannot be asked for with an id that is no area, or with the cursor of another list', async () => {
    const area = await makeArea();
    const other = await makeArea();
    const inner = await makeArea({ parent_id: await make('projects', {}) });
    for (let i = 0; i < 3; i++) await make('tasks', { project_id: area });
    for (const id of ['missing', inner, 'a%22b', '']) {
      const refused = await asAgent(`tasks?area_id=${id}`);
      expect([id, refused.status, refused.json.error.code]).toEqual([id, 400, 'invalid_input']);
    }
    const next = (await asAgent(`tasks?area_id=${area}&limit=1`)).json.next;
    const plain = (await asAgent('tasks?limit=1')).json.next;
    const forged = (parts: unknown[]) => Buffer.from(JSON.stringify(parts)).toString('base64url');
    const tries = [
      `area_id=${other}&cursor=${next}`, `cursor=${next}`, `area_id=${area}&cursor=${plain}`, `area_id=${area}&cursor=x`,
      ...[['', area, area, []], ['', area, area, [[1, 2]]], ['', area, area, [['a', 'b']]], ['', area, '~', null], ['', area, 'a"', [['a', 1]]], ['', area, area, [[area, 1]], 1]].map((parts) => `area_id=${area}&cursor=${forged(parts)}`),
    ];
    for (const query of tries) expect([query, (await asAgent(`tasks?${query}`)).status]).toEqual([query, 400]);
  });

  it('read the area as the app does, and keep project_id as it is stored', async () => {
    const area = await makeArea();
    const below = await make('projects', { parent_id: area });
    const project = await make('projects', {});
    for (const [fields, project_id, area_id] of [
      [{ project_id: area }, area, area], [{ project_id: below }, below, area], [{ project_id: project, area_id: area }, project, area],
      [{ project_id: project, area_id: below }, project, null], [{ project_id: project, area_id: 'missing' }, project, null], [{}, null, null],
    ] as const) {
      const id = await make('tasks', fields);
      expect((await asAgent(`tasks/${id}`)).json).toMatchObject({ project_id, area_id });
      expect((await asAgent('tasks?limit=1')).json.tasks[0]).toMatchObject({ id, project_id, area_id });
      expect((await asAgent(`tasks/${id}/urgent`, { method: 'POST' })).json).toMatchObject({ project_id, area_id });
    }
  });

  it('leaves out a sealed task', async () => {
    const area = await makeArea();
    const project = await make('projects', {});
    const top = await make('tasks', { project_id: project, area_id: area, title: 'enc:v1:abc' });
    const open = await make('tasks', { project_id: project, parent_id: top });
    await expectSameAsReading(area, [open]);
  });
});

describe('a task made with area_id', () => {
  const stored = async (id: string) => {
    const { project_id = null, area_id = null } = (await asAlice(`/api/v1/tasks/${id}`)).json;
    return { project_id, area_id };
  };

  it('is stored as the app stores it', async () => {
    const area = await makeArea();
    const below = await make('projects', { parent_id: area });
    const project = await make('projects', {});
    for (const [fields, write] of [
      [{ area_id: area }, { project_id: area, area_id: null }],
      [{ area_id: area, project_id: project }, { project_id: project, area_id: area }],
      [{ area_id: area, project_id: area }, { project_id: area, area_id: null }],
      [{ area_id: area, project_id: below }, { project_id: below, area_id: null }],
    ] as const) {
      const made = await asAgent('tasks', { body: { title: 'Send the estimate', ...fields } });
      expect([made.status, made.json.project_id, made.json.area_id]).toEqual([201, write.project_id, area]);
      expect(await stored(made.json.id)).toEqual(write);
      expect((await asAgent(`tasks/${made.json.id}`)).json).toMatchObject({ project_id: write.project_id, area_id: area });
    }
    expect((await pages(`area_id=${area}`, 100)).flat().length).toBe(4);
  });

  it('is refused when area_id names no area, or project_id is in another one, and writes nothing', async () => {
    const area = await makeArea();
    const other = await makeArea();
    const below = await make('projects', { parent_id: other });
    const project = await make('projects', {});
    const inner = await makeArea({ parent_id: project });
    const archived = await makeArea({ archived: true });
    const deleted = await makeArea({ deleted_at: Date.now() });
    const theirs = await makeArea({}, bob);
    for (const fields of [
      ...[project, inner, below, archived, deleted, theirs, 'missing', '', 5, null, ['a']].map((area_id) => ({ area_id })),
      { area_id: area, project_id: other }, { area_id: area, project_id: below }, { area_id: area, project_id: 'missing' }, { area_id: 'missing', project_id: project },
    ]) {
      const refused = await asAgent('tasks', { body: { title: 'x', ...fields } });
      expect([fields, refused.status, refused.json.error.code]).toEqual([fields, 400, 'invalid_input']);
      expect(refused.json.error.message).toMatch(/^(area|project)_id: (must be|no such|project_id is in another)/);
    }
    expect((await asAlice('/api/v1/tasks')).json.tasks ?? []).toEqual([]);
  });

  it('is made once for one Idempotency-Key, and refused for another area', async () => {
    const [area, other] = [await makeArea(), await makeArea()];
    const send = (body: object) => asAgent('tasks', { headers: { 'Idempotency-Key': 'run-7' }, body: { title: 'Once', ...body } });
    const first = await send({ area_id: area });
    const again = await send({ area_id: area });
    expect([first.status, again.status, again.json]).toEqual([201, 200, first.json]);
    for (const body of [{ area_id: other }, {}, { project_id: area }]) expect((await send(body)).status).toBe(409);
  });
});

describe('a request without area_id', () => {
  it('keeps the digest it had before areas, so a retry across the update makes nothing new', async () => {
    const project = await make('projects', {});
    const label = (await asAlice('/api/v1/labels', { body: { name: 'roof' } })).json.id;
    const body = { labels: [label], project_id: project, title: ' Fix the roof ', due: { time: '09:30', date: '2026-12-31' }, priority: 2, description: 'Before the rain' };
    const made = await asAgent('tasks', { headers: { 'Idempotency-Key': 'run-8' }, body });
    expect(made.status).toBe(201);
    const content = `{"title":"Fix the roof","description":"Before the rain","priority":2,"due":{"date":"2026-12-31","time":"09:30"},"project_id":"${project}","labels":["${label}"]}`;
    const digest = createHash('sha256').update(`${made.json.id}\0${content}`).digest('hex');
    const { json } = await worker.call('/api/v1/sync', { jwt: alice, body: { device: 'screen', cursor: 0, ops: [] } });
    const ops = json.ops.filter((op: { entityId: string }) => op.entityId === made.json.id);
    expect(ops.find((op: { field: string }) => op.field === 'created_at').id).toBe(digest);
    expect(ops.map((op: { field: string }) => op.field).sort()).toEqual(['agent_name', 'created_at', 'description', 'due', 'labels', 'position', 'priority', 'project_id', 'title']);
  });
});

describe('areas and shared projects', () => {
  const share = async (project: string) => expect((await asAlice(`/api/v1/projects/${project}/members`, { body: { email: `bob${run}@example.com`, role: 'editor' } })).status).toBeLessThan(300);

  it('finds the tasks of shared projects that are in an area of one\'s own, and shows it to no one else', async () => {
    const area = await makeArea();
    const project = await make('projects', {});
    const below = await make('projects', { parent_id: area });
    await share(project);
    await share(below);
    const nested = await make('projects', { parent_id: below });
    const made = await asAgent('tasks', { body: { title: 'Both', project_id: project, area_id: area } });
    expect([made.status, made.json.area_id]).toEqual([201, area]);
    const inside = [made.json.id, await make('tasks', { project_id: below }), await make('tasks', { project_id: nested }), await make('tasks', { project_id: area }), await make('tasks', { project_id: project, parent_id: made.json.id })];
    await make('tasks', { project_id: project });
    await expectSameAsReading(area, inside);

    const ofBob = await newAgent('Of Bob', bob);
    expect((await asAgent(`tasks/${made.json.id}`, {}, ofBob.key)).json).toMatchObject({ project_id: project, area_id: null });
    expect((await pages('', 100, ofBob.key)).flat().map((task) => task.area_id)).toEqual([null, null, null, null]);
    expect((await asAgent(`tasks?area_id=${area}`, {}, ofBob.key)).status).toBe(400);
  });

  it('knows a shared area, for its owner and for a member', async () => {
    const area = await makeArea();
    const below = await make('projects', { parent_id: area });
    await share(area);
    const project = await make('projects', {});
    const inside = [await make('tasks', { project_id: area }), await make('tasks', { project_id: below }), await make('tasks', { project_id: project, area_id: area })];
    await expectSameAsReading(area, inside);
    const ofBob = await newAgent('Of Bob', bob);
    const projects = (await asAgent('projects', {}, ofBob.key)).json.projects;
    expect(projects).toEqual([{ id: area, name: 'Accounting', kind: 'area' }]);
    await expectSameAsReading(area, [inside[0]], ofBob.key);
    const made = await asAgent('tasks', { body: { title: 'By Bob', area_id: area } }, ofBob.key);
    expect([made.status, made.json.project_id, made.json.area_id]).toEqual([201, area, area]);
    await expectSameAsReading(area, [...inside, made.json.id]);
  });
});
