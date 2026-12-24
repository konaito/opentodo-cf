import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startWorker, type TestWorker } from './fixtures/startWorker.ts';

const AGENT_CLIENT = 'agents.access';
const DEPLOY_CLIENT = 'deploy.access';
const DAY = 24 * 60 * 60_000;

let worker: TestWorker;
let alice: string;
let bob: string;
let service: string;
let agent: { id: string; key: string; tokenId: string };

const asAlice = (path: string, more: Record<string, unknown> = {}) => worker.call(path, { jwt: alice, ...more });
const asAgent = (path: string, more: Record<string, unknown> = {}) => worker.call(path, { jwt: service, key: agent.key, ...more });

async function newAgent(name: string, jwt = alice) {
  const created = await worker.call('/api/v1/agents', { jwt, body: { name } });
  expect(created.status).toBe(201);
  const minted = await worker.call(`/api/v1/agents/${created.json.id}/tokens`, { jwt, body: { name: 'cron', scope: 'agent' } });
  expect(minted.status).toBe(201);
  return { id: created.json.id as string, key: minted.json.secret as string, tokenId: minted.json.token.id as string };
}

async function aliceTask(fields: Record<string, unknown> = {}): Promise<string> {
  const made = await asAlice('/api/v1/tasks', { body: { title: 'By a person', ...fields } });
  expect(made.status).toBe(201);
  return made.json.id;
}

const holdMinute = () => worker.db.prepare('UPDATE agents SET minute = ?1, minute_requests = 0').bind(Math.floor(Date.now() / 60_000) + 1).run();
const agentRow = () => worker.db.prepare('SELECT * FROM agents WHERE id = ?1').bind(agent.id).first();
const tokenRow = () => worker.db.prepare('SELECT * FROM agent_tokens WHERE id = ?1').bind(agent.tokenId).first<{ last_used_at: number }>();
const push = (jwt: string, ops: object[], device = 'old-screen') => worker.call('/api/v1/sync', { jwt, body: { device, cursor: 0, ops } });

interface SyncedOp {
  entity: string;
  entityId: string;
  field: string;
  value: unknown;
  device: string;
}

async function syncedOps(jwt = alice, from = worker): Promise<SyncedOp[]> {
  const ops: SyncedOp[] = [];
  const device = `screen-${crypto.randomUUID()}`;
  let cursor = 0;
  let more = true;
  while (more) {
    const { json } = await from.call('/api/v1/sync', { jwt, body: { device, cursor, ops: [] } });
    ops.push(...json.ops);
    cursor = json.cursor;
    more = json.hasMore;
  }
  return ops;
}

beforeAll(async () => {
  worker = await startWorker('agents', { AGENT_CLIENT_IDS: AGENT_CLIENT, ACCESS_ALLOWED_EMAILS: 'alice@example.com,bob@example.com' });
  alice = await worker.person('alice@example.com');
  bob = await worker.person('bob@example.com');
  service = await worker.service(AGENT_CLIENT);
});

afterAll(async () => {
  await worker?.stop();
});

beforeEach(async () => {
  await worker.call('/api/v1/me', { jwt: alice });
  for (const { id } of (await asAlice('/api/v1/agents')).json?.agents ?? []) await asAlice(`/api/v1/agents/${id}`, { method: 'DELETE' });
  agent = await newAgent('Night watch');
});

describe('what an agent may do', () => {
  it('creates a task that reaches the open screen with the name of the agent', async () => {
    const project = (await asAlice('/api/v1/projects', { body: { name: 'House' } })).json.id;
    const label = (await asAlice('/api/v1/labels', { body: { name: 'roof' } })).json.id;
    const made = await asAgent('/api/v1/agent/tasks', {
      body: { title: 'Fix the roof', description: 'Before the rain', priority: 2, due: { date: '2026-12-31', time: '09:30' }, project_id: project, labels: [label] },
    });
    expect(made.status).toBe(201);
    expect(made.json).toMatchObject({ title: 'Fix the roof', description: 'Before the rain', priority: 2, project_id: project, labels: [label], agent_name: 'Night watch' });

    const ops = (await syncedOps()).filter((op) => op.entityId === made.json.id);
    expect(Object.fromEntries(ops.map((op) => [op.field, op.value]))).toMatchObject({ title: 'Fix the roof', agent_name: 'Night watch', due: { date: '2026-12-31', time: '09:30' } });
    expect(new Set(ops.map((op) => op.device))).toEqual(new Set([`agent:${agent.id}`]));
  });

  it('marks a task a person wrote as urgent and changes nothing else', async () => {
    const id = await aliceTask({ description: 'Mine', priority: 3 });
    const before = (await asAlice(`/api/v1/tasks/${id}`)).json;
    expect((await asAgent(`/api/v1/agent/tasks/${id}/urgent`, { method: 'POST' })).status).toBe(200);
    expect((await asAlice(`/api/v1/tasks/${id}`)).json).toEqual({ ...before, priority: 1 });
  });

  it('writes nothing when the task is urgent already', async () => {
    const id = await aliceTask({ priority: 1 });
    const before = (await syncedOps()).length;
    expect((await asAgent(`/api/v1/agent/tasks/${id}/urgent`, { method: 'POST' })).status).toBe(200);
    expect((await syncedOps()).length).toBe(before);
  });

  it('adds a memo as a comment and leaves the description a person wrote', async () => {
    const id = await aliceTask({ description: 'Mine' });
    const added = await asAgent(`/api/v1/agent/tasks/${id}/comments`, { body: { body: 'The build failed twice' } });
    expect(added.status).toBe(201);
    expect((await asAlice(`/api/v1/tasks/${id}`)).json.description).toBe('Mine');
    const comment = Object.fromEntries((await syncedOps()).filter((op) => op.entityId === added.json.id).map((op) => [op.field, op.value]));
    expect(comment).toMatchObject({ task_id: id, body: 'The build failed twice', agent_name: 'Night watch' });
    const read = await asAgent(`/api/v1/agent/tasks/${id}`);
    expect(read.json.comments).toEqual([{ id: added.json.id, body: 'The build failed twice', created_at: expect.any(Number), agent_name: 'Night watch' }]);
  });

  it('reads open tasks, projects and labels without anything about people or files', async () => {
    const open = await aliceTask({ title: 'Open', assignee_id: 'someone' });
    const done = await aliceTask({ title: 'Done', completed_at: Date.now() });
    const list = await asAgent('/api/v1/agent/tasks?limit=100');
    const ids = list.json.tasks.map((task: { id: string }) => task.id);
    expect(ids).toContain(open);
    expect(ids).not.toContain(done);
    for (const task of list.json.tasks) {
      expect(Object.keys(task).filter((key) => !['id', 'title', 'project_id', 'area_id', 'parent_id', 'priority', 'due', 'labels', 'created_at', 'completed_at', 'agent_name'].includes(key))).toEqual([]);
    }
    for (const path of ['projects', 'labels']) {
      const rows = (await asAgent(`/api/v1/agent/${path}`)).json[path];
      for (const row of rows) expect(Object.keys(row).sort()).toEqual(path === 'projects' ? ['id', 'kind', 'name'] : ['id', 'name']);
    }
  });

  it('pages through every open task once', async () => {
    const made = new Set<string>();
    for (let i = 0; i < 7; i++) made.add(await aliceTask({ title: `Page ${i}`, priority: 1 }));
    const seen: string[] = [];
    let cursor = '';
    do {
      const page = await asAgent(`/api/v1/agent/tasks?urgent=true&limit=3${cursor && `&cursor=${encodeURIComponent(cursor)}`}`);
      expect(page.status).toBe(200);
      expect(page.json.tasks.length).toBeLessThanOrEqual(3);
      seen.push(...page.json.tasks.map((task: { id: string }) => task.id));
      cursor = page.json.next ?? '';
    } while (cursor);
    expect(new Set(seen).size).toBe(seen.length);
    for (const id of made) expect(seen).toContain(id);
  });
});

describe('what an agent may not do', () => {
  it('has no route to complete, delete, restore, rewrite or lower a task, whoever made it', async () => {
    const own = (await asAgent('/api/v1/agent/tasks', { body: { title: 'By the agent', priority: 1 } })).json.id;
    for (const id of [own, await aliceTask({ priority: 1 })]) {
      const before = (await asAlice(`/api/v1/tasks/${id}`)).json;
      const tries: [string, string, unknown?][] = [
        ['PATCH', '', { completed_at: 1 }], ['PATCH', '', { deleted_at: null }], ['PATCH', '', { title: 'x' }], ['PATCH', '', { priority: 4 }],
        ['PUT', '', { title: 'x' }], ['DELETE', ''], ['POST', '', { title: 'x' }], ['POST', '/complete'], ['POST', '/restore'], ['DELETE', '/purge'], ['DELETE', '/urgent'], ['PUT', '/urgent', { priority: 4 }],
        ['GET', '/history'], ['DELETE', '/comments'],
      ];
      for (const [method, suffix, body] of tries) {
        expect([method, suffix, (await asAgent(`/api/v1/agent/tasks/${id}${suffix}`, { method, body })).status]).toEqual([method, suffix, 403]);
      }
      expect((await asAlice(`/api/v1/tasks/${id}`)).json).toEqual(before);
    }
  });

  it('refuses a method override', async () => {
    const id = await aliceTask();
    for (const header of ['X-HTTP-Method-Override', 'X-HTTP-Method', 'X-Method-Override']) {
      await asAgent(`/api/v1/agent/tasks/${id}/urgent?_method=DELETE`, { method: 'POST', headers: { [header]: 'DELETE' } });
    }
    expect((await asAlice(`/api/v1/tasks/${id}`)).status).toBe(200);
  });

  it('refuses every route of the app itself', async () => {
    const id = await aliceTask();
    const routes: [string, string, unknown?][] = [
      ['POST', '/api/v1/sync', { device: 'agent', cursor: 0, ops: [] }], ['GET', '/api/v1/sync/events?device=x'], ['GET', '/api/v1/export'], ['GET', '/api/v1/me'], ['DELETE', '/api/v1/me', { confirmEmail: 'alice@example.com' }],
      ['GET', '/api/v1/me/profile'], ['GET', '/api/v1/me/encryption'], ['GET', '/api/v1/my-turn'], ['GET', '/api/v1/workspaces'], ['GET', '/api/v1/agents'], ['POST', '/api/v1/agents', { name: 'Another' }],
      ['POST', `/api/v1/agents/${agent.id}/tokens`, { name: 'more' }], ['GET', '/api/v1/tasks'], ['GET', `/api/v1/tasks/${id}`], ['POST', '/api/v1/tasks', { title: 'x' }], ['PATCH', `/api/v1/tasks/${id}`, { completed_at: 1 }],
      ['DELETE', `/api/v1/tasks/${id}`], ['DELETE', `/api/v1/tasks/${id}/purge`], ['GET', `/api/v1/tasks/${id}/history`], ['POST', '/api/v1/trash/purge', {}], ['GET', '/api/v1/projects'],
      ['GET', '/api/v1/agent'], ['GET', '/api/v1/agent/me'], ['POST', '/api/v1/agent/sync', {}], ['POST', '/api/v1/agent/tasks/batch', [{ title: 'x' }]], ['POST', '/api/v1/agent/projects', { name: 'x' }],
    ];
    for (const [method, path, body] of routes) expect([method, path, (await asAgent(path, { method, body })).status]).toEqual([method, path, 403]);
    expect((await asAlice(`/api/v1/tasks/${id}`)).status).toBe(200);
  });

  it('refuses a field it may not set, instead of dropping it', async () => {
    const id = await aliceTask();
    const before = (await syncedOps()).length;
    const extras = { id: 'mine', completed_at: 1, deleted_at: 1, assignee_id: 'x', parent_id: id, position: 0, notes_doc: 'x', recurrence: {}, agent_name: 'Someone', created_at: 1, 'fields.a': 1, fields: { a: 1 }, 'appends.a': 'x', author_id: 'x' };
    for (const [field, value] of Object.entries(extras)) {
      const refused = await asAgent('/api/v1/agent/tasks', { body: { title: 'x', [field]: value } });
      expect([field, refused.status, refused.json.error.code]).toEqual([field, 400, 'invalid_input']);
    }
    for (const body of [{ body: 'x', author_id: 'x' }, { body: 'x', task_id: 'y' }, { body: 'x', mentions: [] }]) {
      expect((await asAgent(`/api/v1/agent/tasks/${id}/comments`, { body })).status).toBe(400);
    }
    expect((await asAgent(`/api/v1/agent/tasks/${id}/urgent`, { body: { priority: 4 } })).status).toBe(400);
    expect((await syncedOps()).length).toBe(before);
  });

  it('refuses values of the wrong shape', async () => {
    const bad = [
      {}, { title: '' }, { title: '  ' }, { title: 5 }, { title: 'x'.repeat(501) }, { title: 'x', priority: 0 }, { title: 'x', priority: 5 }, { title: 'x', priority: '1' }, { title: 'x', priority: null },
      { title: 'x', due: '2026-12-31' }, { title: 'x', due: { date: '2026-02-30' } }, { title: 'x', due: { date: '2026-12-31', time: '24:00' } }, { title: 'x', due: { date: '2026-12-31', tz: 'Asia/Tokyo' } },
      { title: 'x', due: { date: '2026-12-31', time: '09:00', tz: 'Mars/Base' } }, { title: 'x', due: { date: '2026-12-31', extra: 1 } }, { title: 'x', labels: ['unknown'] }, { title: 'x', labels: 'a' }, { title: 'x', project_id: 'unknown' },
      { title: 'x', description: 1 }, [], 'x', null,
    ];
    for (const body of bad) expect([body, (await asAgent('/api/v1/agent/tasks', { body })).status]).toEqual([body, 400]);
    expect((await asAgent('/api/v1/agent/tasks', { text: '{' })).status).toBe(400);
  });

  it('refuses a body over the limit', async () => {
    const refused = await asAgent('/api/v1/agent/tasks', { body: { title: 'x', description: 'x'.repeat(70_000) } });
    expect([refused.status, refused.json.error.code]).toEqual([413, 'too_large']);
  });

  it('cannot see or touch what belongs to someone else', async () => {
    await worker.call('/api/v1/me', { jwt: bob });
    const theirs = (await worker.call('/api/v1/tasks', { jwt: bob, body: { title: 'By Bob' } })).json.id;
    const project = (await worker.call('/api/v1/projects', { jwt: bob, body: { name: 'Of Bob' } })).json.id;
    for (const [path, more] of [['', {}], ['/urgent', { method: 'POST' }], ['/comments', { body: { body: 'x' } }]] as const) {
      expect((await asAgent(`/api/v1/agent/tasks/${theirs}${path}`, more)).status).toBe(404);
    }
    expect((await asAgent('/api/v1/agent/tasks', { body: { title: 'x', project_id: project } })).status).toBe(400);
    expect((await asAgent('/api/v1/agent/tasks?limit=100')).text).not.toContain('By Bob');
    expect((await asAgent('/api/v1/agent/projects')).text).not.toContain('Of Bob');
    expect((await worker.call(`/api/v1/agents/${agent.id}`, { jwt: bob, method: 'DELETE' })).status).toBe(404);
    expect((await worker.call(`/api/v1/agents/${agent.id}/tokens`, { jwt: bob, body: { name: 'x' } })).status).toBe(404);
  });

  it('refuses a deleted task and a completed one', async () => {
    const deleted = await aliceTask();
    await asAlice(`/api/v1/tasks/${deleted}`, { method: 'DELETE' });
    const done = await aliceTask({ completed_at: Date.now() });
    for (const [id, status] of [[deleted, 404], [done, 409]] as const) {
      expect((await asAgent(`/api/v1/agent/tasks/${id}/urgent`, { method: 'POST' })).status).toBe(status);
      expect((await asAgent(`/api/v1/agent/tasks/${id}/comments`, { body: { body: 'x' } })).status).toBe(status);
    }
  });
});

describe('a request sent twice', () => {
  const twice = { headers: { 'Idempotency-Key': 'run-7' } };

  it('makes one task and one memo, also when both arrive at once', async () => {
    const send = () => asAgent('/api/v1/agent/tasks', { ...twice, body: { title: 'Once' } });
    const made = await Promise.all([send(), send(), send()]);
    const ids = new Set(made.map((answer) => answer.json.id));
    expect([ids.size, made.map((answer) => answer.status).sort()]).toEqual([1, [200, 200, 201]]);
    const [id] = ids;
    const memo = () => asAgent(`/api/v1/agent/tasks/${id}/comments`, { ...twice, body: { body: 'Once' } });
    expect([(await memo()).status, (await memo()).status]).toEqual([201, 200]);
    expect((await asAgent(`/api/v1/agent/tasks/${id}`)).json.comments.length).toBe(1);
    await asAlice(`/api/v1/tasks/${id}`, { method: 'PATCH', body: { completed_at: Date.now(), title: 'Edited by a person' } });
    expect([(await send()).json.title, (await memo()).status]).toEqual(['Edited by a person', 200]);
  });

  it('refuses the same key with other content and writes nothing', async () => {
    const first = await asAgent('/api/v1/agent/tasks', { ...twice, body: { title: 'First' } });
    const before = (await syncedOps()).length;
    for (const body of [{ title: 'Second' }, { title: 'First', priority: 1 }, { title: 'First', due: { date: '2026-12-31' } }]) {
      const refused = await asAgent('/api/v1/agent/tasks', { ...twice, body });
      expect([refused.status, refused.json.error.code]).toEqual([409, 'idempotency_conflict']);
      expect(refused.text).not.toContain(first.json.id);
    }
    expect((await syncedOps()).length).toBe(before);
    for (const bad of ['x'.repeat(201), 'a b']) expect([bad.length, (await asAgent('/api/v1/agent/tasks', { headers: { 'Idempotency-Key': bad }, body: { title: 'x' } })).status]).toEqual([bad.length, 400]);
  });

  it('does not make a task again after a person deleted or purged it', async () => {
    const send = () => asAgent('/api/v1/agent/tasks', { ...twice, body: { title: 'Unwanted' } });
    const { id } = (await send()).json;
    await asAlice(`/api/v1/tasks/${id}`, { method: 'DELETE' });
    expect((await send()).status).toBe(410);
    expect((await asAlice(`/api/v1/tasks/${id}/purge`, { method: 'DELETE' })).status).toBe(204);
    expect((await send()).status).toBe(410);
    expect((await asAlice('/api/v1/tasks')).text).not.toContain('Unwanted');
  });

  it('tells an agent nothing about the same key of another agent', async () => {
    const other = await newAgent('Day watch');
    const mine = await asAgent('/api/v1/agent/tasks', { ...twice, body: { title: 'Mine' } });
    const theirs = await worker.call('/api/v1/agent/tasks', { jwt: service, key: other.key, ...twice, body: { title: 'Theirs' } });
    expect(theirs.status).toBe(201);
    expect(theirs.json.id).not.toBe(mine.json.id);
  });
});

describe('the name of the agent', () => {
  it('is refused from a person, when making and when editing, through REST and through sync', async () => {
    const own = (await asAgent('/api/v1/agent/tasks', { body: { title: 'By the agent' } })).json.id;
    const memo = (await asAgent(`/api/v1/agent/tasks/${own}/comments`, { body: { body: 'Memo' } })).json.id;
    expect((await asAlice('/api/v1/tasks', { body: { title: 'x', agent_name: 'Night watch' } })).status).toBe(403);
    for (const agent_name of ['Someone', '']) expect((await asAlice(`/api/v1/tasks/${own}`, { method: 'PATCH', body: { agent_name } })).status).toBe(403);

    const ts = Date.now() + 1000;
    const forged = await push(alice, [
      { id: 'f1', entity: 'task', entityId: own, field: 'agent_name', value: 'Someone', ts, device: 'old-screen' },
      { id: 'f2', entity: 'comment', entityId: memo, field: 'agent_name', value: '', ts, device: 'old-screen' },
      { id: 'f3', entity: 'task', entityId: 'forged-task', field: 'title', value: 'Forged', ts, device: 'old-screen' },
      { id: 'f4', entity: 'task', entityId: 'forged-task', field: 'agent_name', value: 'Night watch', ts, device: 'old-screen' },
      { id: 'f5', entity: 'task', entityId: 'forged-task', field: 'priority', value: 1, ts, device: `agent:${agent.id}` },
    ]);
    expect(forged.json.rejected.map((r: { id: string }) => r.id).sort()).toEqual(['f1', 'f2', 'f4', 'f5']);
    expect((await asAlice(`/api/v1/tasks/${own}`)).json.agent_name).toBe('Night watch');
    expect((await asAgent(`/api/v1/agent/tasks/${own}`)).json.comments[0].agent_name).toBe('Night watch');
    expect((await asAlice('/api/v1/tasks/forged-task')).json.agent_name).toBeUndefined();
  });

  it('stays when a screen that does not know it edits the task', async () => {
    const own = (await asAgent('/api/v1/agent/tasks', { body: { title: 'By the agent' } })).json.id;
    const ts = Date.now() + 1000;
    const edits = Object.entries({ title: 'Edited', completed_at: ts, description: 'More' }).map(([field, value]) => ({ id: `e-${field}`, entity: 'task', entityId: own, field, value, ts, device: 'old-screen' }));
    expect((await push(alice, edits)).json.rejected).toEqual([]);
    expect((await asAlice(`/api/v1/tasks/${own}`)).json).toMatchObject({ title: 'Edited', agent_name: 'Night watch' });
  });

  it('stays on tasks and memos after the agent is deleted, and names it in the history', async () => {
    const own = (await asAgent('/api/v1/agent/tasks', { body: { title: 'By the agent' } })).json.id;
    await asAgent(`/api/v1/agent/tasks/${own}/comments`, { body: { body: 'Memo' } });
    const theirs = await aliceTask();
    await asAgent(`/api/v1/agent/tasks/${theirs}/urgent`, { method: 'POST' });
    expect((await asAlice(`/api/v1/agents/${agent.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await asAgent('/api/v1/agent/tasks')).status).toBe(401);
    expect((await asAlice(`/api/v1/tasks/${own}`)).json).toMatchObject({ title: 'By the agent', agent_name: 'Night watch' });
    expect((await syncedOps()).filter((op) => op.entity === 'comment' && op.field === 'agent_name').map((op) => op.value)).toContain('Night watch');
    const sets = (await asAlice(`/api/v1/tasks/${theirs}/history`)).json.changeSets;
    expect(sets.at(-1)).toMatchObject({ device: `agent:${agent.id}`, device_label: 'AI (Night watch)', changes: [{ field: 'priority', to: 1 }] });
    expect(sets[0].device_label).toBeUndefined();
  });
});

describe('a shared project', () => {
  it('lets the agent of a member read it, and write only as far as that member may', async () => {
    await worker.call('/api/v1/me', { jwt: bob });
    const project = (await asAlice('/api/v1/projects', { body: { name: 'Shared' } })).json.id;
    const made = await asAgent('/api/v1/agent/tasks', { body: { title: 'Before sharing', project_id: project } });
    const share = await asAlice(`/api/v1/projects/${project}/members`, { body: { email: 'bob@example.com', role: 'viewer' } });
    expect(share.status).toBeLessThan(300);

    const after = await asAgent('/api/v1/agent/tasks', { headers: { 'Idempotency-Key': 'shared-1' }, body: { title: 'After sharing', project_id: project } });
    expect(after.status).toBe(201);
    expect((await asAgent('/api/v1/agent/tasks', { headers: { 'Idempotency-Key': 'shared-1' }, body: { title: 'After sharing', project_id: project } })).status).toBe(200);
    const seen = (await syncedOps(bob)).filter((op) => op.field === 'agent_name').map((op) => op.entityId);
    expect(seen).toEqual(expect.arrayContaining([made.json.id, after.json.id]));

    const viewer = await newAgent('Of Bob', bob);
    const asViewer = (path: string, more = {}) => worker.call(path, { jwt: service, key: viewer.key, ...more });
    const listed = (await asViewer('/api/v1/agent/tasks')).json.tasks.map((task: { title: string }) => task.title);
    expect(listed).toEqual(expect.arrayContaining(['Before sharing', 'After sharing']));
    expect((await asViewer(`/api/v1/agent/tasks?project_id=${project}`)).json.tasks.length).toBe(2);
    expect((await asViewer(`/api/v1/agent/tasks/${made.json.id}/urgent`, { method: 'POST' })).status).toBe(403);
    expect((await asViewer('/api/v1/agent/tasks', { body: { title: 'x', project_id: project } })).status).toBe(403);

    const everything: string[] = [];
    let next = '';
    do {
      const page = await asViewer(`/api/v1/agent/tasks?limit=1${next && `&cursor=${next}`}`);
      everything.push(...page.json.tasks.map((task: { title: string }) => task.title));
      next = page.json.next ?? '';
    } while (next);
    expect(everything.sort()).toEqual([...listed].sort());

    expect((await asAlice(`/api/v1/projects/${project}/members/${(await worker.call('/api/v1/me', { jwt: bob })).json.user.id}`, { method: 'DELETE' })).status).toBeLessThan(300);
    expect((await asViewer(`/api/v1/agent/tasks/${made.json.id}`)).status).toBe(404);
  });
});

describe('what a refusal costs', () => {
  it('writes nothing for a wrong key or past a limit, and the last use at most every ten minutes', async () => {
    await asAgent('/api/v1/agent/tasks');
    const used = (await tokenRow())!.last_used_at;
    expect(used).toEqual(expect.any(Number));
    await asAgent('/api/v1/agent/tasks');
    expect((await tokenRow())!.last_used_at).toBe(used);
    await worker.db.prepare('UPDATE agent_tokens SET last_used_at = ?1 WHERE id = ?2').bind(used - 11 * 60_000, agent.tokenId).run();
    await asAgent('/api/v1/agent/tasks');
    expect((await tokenRow())!.last_used_at).toBeGreaterThanOrEqual(used);

    await holdMinute();
    await worker.db.prepare('UPDATE agents SET minute_requests = 60 WHERE id = ?1').bind(agent.id).run();
    await worker.db.prepare('UPDATE agent_tokens SET last_used_at = 1 WHERE id = ?1').bind(agent.tokenId).run();
    const before = [await agentRow(), await tokenRow()];
    expect((await asAgent('/api/v1/agent/tasks')).status).toBe(429);
    expect((await asAgent('/api/v1/agent/tasks', { key: `otak_${'b'.repeat(43)}` })).status).toBe(401);
    expect([await agentRow(), await tokenRow()]).toEqual(before);
  });

  it('refuses a cursor or a parameter it did not hand out', async () => {
    for (const query of ['cursor=x', `cursor=${Buffer.from('["",1,"a"]').toString('base64url')}`, 'limit=0', 'limit=101', 'limit=a', 'include_deleted=true', 'urgent=false', 'project_id=a%22b']) {
      expect([query, (await asAgent(`/api/v1/agent/tasks?${query}`)).status]).toEqual([query, 400]);
    }
  });
});

describe('who gets in', () => {
  const list = '/api/v1/agent/tasks';

  it('needs both the service token of agents and a live key', async () => {
    const deploy = await worker.service(DEPLOY_CLIENT);
    const expired = await worker.service(AGENT_CLIENT, '-1m');
    const tries: [string, Parameters<TestWorker['call']>[1], number][] = [
      ['nothing', {}, 401], ['the key alone', { key: agent.key }, 401], ['the service token alone', { jwt: service }, 401], ['a wrong key', { jwt: service, key: `${agent.key}x` }, 401],
      ['an expired Access token', { jwt: expired, key: agent.key }, 401], ['another service token', { jwt: deploy, key: agent.key }, 403], ['a person with the key', { jwt: alice, key: agent.key }, 403],
      ['the key as a bearer token', { jwt: service, headers: { Authorization: `Bearer ${agent.key}` } }, 401], ['the key in the address', { jwt: service }, 401],
    ];
    for (const [what, options, status] of tries) expect([what, (await worker.call(what.endsWith('address') ? `${list}?key=${agent.key}` : list, options)).status]).toEqual([what, status]);
    expect((await asAgent(list)).status).toBe(200);
  });

  it('stops one agent at once and leaves the others', async () => {
    const other = await newAgent('Day watch');
    const status = async (key: string) => (await worker.call(list, { jwt: service, key })).status;
    expect((await asAlice(`/api/v1/agents/${agent.id}/disable`, { method: 'POST', headers: { 'Content-Type': 'application/json' } })).json.disabledAt).toEqual(expect.any(Number));
    expect([await status(agent.key), await status(other.key)]).toEqual([401, 200]);
    await asAlice(`/api/v1/agents/${agent.id}/reactivate`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    expect(await status(agent.key)).toBe(200);
    expect((await asAlice(`/api/v1/agents/${agent.id}/tokens/${agent.tokenId}`, { method: 'DELETE' })).status).toBe(204);
    expect(await status(agent.key)).toBe(401);
    await asAlice(`/api/v1/agents/${other.id}`, { method: 'DELETE' });
    expect(await status(other.key)).toBe(401);
  });

  it('refuses a key past its expiry', async () => {
    await worker.db.prepare('UPDATE agent_tokens SET expires_at = ?1 WHERE id = ?2').bind(Date.now() - 1, agent.tokenId).run();
    expect((await asAgent(list)).status).toBe(401);
  });

  it('gives a key 90 days unless told otherwise, and never more than a year', async () => {
    const expiry = async (body: object) => (await asAlice(`/api/v1/agents/${agent.id}/tokens`, { body: { name: 'k', ...body } })).json.token?.expiresAt;
    expect(Math.round(((await expiry({})) - Date.now()) / DAY)).toBe(90);
    expect(Math.round(((await expiry({ expiresInDays: 7 })) - Date.now()) / DAY)).toBe(7);
    for (const expiresInDays of [0, -1, 366, 1.5, '7', null]) expect((await asAlice(`/api/v1/agents/${agent.id}/tokens`, { body: { name: 'k', expiresInDays } })).status).toBe(400);
  });

  it('refuses the agent of an account that was deactivated', async () => {
    await worker.db.prepare("UPDATE users SET status = 'deactivated' WHERE email = 'alice@example.com'").run();
    try {
      expect((await asAgent(list)).status).toBe(403);
    } finally {
      await worker.db.prepare("UPDATE users SET status = 'active' WHERE email = 'alice@example.com'").run();
    }
  });

  it('keeps only a hash of the key and shows the key once', async () => {
    const stored = JSON.stringify([(await worker.db.prepare('SELECT * FROM agents').all()).results, (await worker.db.prepare('SELECT * FROM agent_tokens').all()).results]);
    expect(stored).not.toContain(agent.key);
    expect(stored).not.toContain(agent.key.slice(-20));
    for (const path of ['/api/v1/agents', `/api/v1/agents/${agent.id}/tokens`, '/api/v1/export']) {
      const answer = await asAlice(path);
      expect(answer.status).toBe(200);
      expect(answer.text).not.toContain(agent.key);
      expect(answer.text).not.toContain('hash');
    }
    expect((await asAgent(list)).headers.get('cache-control')).toBe('no-store');
  });

  it('refuses everything of an account with end-to-end encryption, and makes no key for it', async () => {
    const id = await aliceTask();
    await asAlice('/api/v1/me/encryption', { method: 'PUT', body: { version: 1 } });
    try {
      for (const [path, more] of [[list, {}], [`${list}/${id}`, {}], [list, { body: { title: 'x' } }], [`${list}/${id}/urgent`, { method: 'POST' }], [`${list}/${id}/comments`, { body: { body: 'x' } }]] as const) {
        const refused = await asAgent(path, more);
        expect([path, refused.status, refused.json.error.code]).toEqual([path, 409, 'encryption_enabled']);
      }
      expect((await asAlice(`/api/v1/agents/${agent.id}/tokens`, { body: { name: 'x' } })).status).toBe(409);
    } finally {
      await asAlice('/api/v1/me/encryption', { method: 'DELETE' });
    }
  });

  it('limits the requests of a minute and the writes of a day, per agent', async () => {
    const other = await newAgent('Day watch');
    const extra = (await asAlice(`/api/v1/agents/${agent.id}/tokens`, { body: { name: 'second' } })).json.secret;
    await holdMinute();
    const codes = await Promise.all(Array.from({ length: 70 }, (_, i) => worker.call(list, { jwt: service, key: i % 2 ? agent.key : extra }).then((r) => r.status)));
    expect([codes.filter((code) => code === 200).length, codes.filter((code) => code === 429).length]).toEqual([60, 10]);
    const refused = await asAgent(list);
    expect([refused.status, refused.json.error.code]).toEqual([429, 'rate_limited']);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await worker.call(list, { jwt: service, key: other.key })).status).toBe(200);

    await worker.db.prepare('UPDATE agents SET minute_requests = 0, day_writes = 200 WHERE id = ?1').bind(agent.id).run();
    expect((await asAgent(list)).status).toBe(200);
    expect((await asAgent(list, { body: { title: 'x' } })).status).toBe(429);
  });

  it('removes the agents of a deleted account', async () => {
    const carol = await worker.person('bob@example.com');
    await worker.call('/api/v1/me', { jwt: carol });
    const theirs = await newAgent('Of Bob', carol);
    expect((await worker.call('/api/v1/me', { jwt: carol, method: 'DELETE', body: { confirmEmail: 'bob@example.com' } })).status).toBe(204);
    expect((await worker.call(list, { jwt: service, key: theirs.key })).status).toBe(401);
    expect((await worker.db.prepare('SELECT COUNT(*) AS n FROM agent_tokens WHERE agent_id = ?1').bind(theirs.id).first<{ n: number }>())?.n).toBe(0);
  });
});

describe('without the setting', () => {
  it('lets no agent in and makes no key', async () => {
    const closed = await startWorker('agents-off');
    try {
      const person = await closed.person('alice@example.com');
      expect((await closed.call('/api/v1/agents', { jwt: person })).json.agents).toEqual([]);
      expect((await closed.call('/api/v1/agents', { jwt: person, body: { name: 'x' } })).status).toBe(403);
      for (const name of [AGENT_CLIENT, '', ' ']) {
        expect((await closed.call('/api/v1/agent/tasks', { jwt: await closed.service(name), key: 'otak_x' })).status).toBeGreaterThanOrEqual(401);
      }
      expect((await closed.call('/api/v1/agent/tasks', { jwt: await closed.service(AGENT_CLIENT), key: 'otak_x' })).status).toBe(403);
    } finally {
      await closed.stop();
    }
  });
});

describe('with the kill switch on', () => {
  it('reads and does not write', async () => {
    const paused = await startWorker('agents-paused', { AGENT_CLIENT_IDS: AGENT_CLIENT, KILL_SWITCH: '1' });
    try {
      await paused.call('/api/v1/me', { jwt: await paused.person('alice@example.com') });
      const owner = await paused.db.prepare('SELECT id FROM users').first<{ id: string }>();
      const key = `otak_${'a'.repeat(43)}`;
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
      const hash = Buffer.from(digest).toString('hex');
      await paused.db.prepare("INSERT INTO agents(id, owner_id, name, created_at) VALUES ('a1', ?1, 'Night watch', 1)").bind(owner!.id).run();
      await paused.db.prepare("INSERT INTO agent_tokens(id, agent_id, name, key_hash, created_at, expires_at) VALUES ('k1', 'a1', 'cron', ?1, 1, ?2)").bind(hash, Date.now() + DAY).run();
      const jwt = await paused.service(AGENT_CLIENT);
      expect((await paused.call('/api/v1/agent/tasks', { jwt, key })).status).toBe(200);
      expect((await paused.call('/api/v1/agent/tasks', { jwt, key, body: { title: 'x' } })).status).toBe(503);
    } finally {
      await paused.stop();
    }
  });
});

describe('the changes an account may store', () => {
  const LIMIT = 100;
  const FOR_AGENTS = 80;
  let small: TestWorker;
  let person: string;
  let key: string;

  const write = (path: string, body?: object, headers = {}) => small.call(`/api/v1/agent/${path}`, { jwt: service, key, method: 'POST', body, headers });
  const personWrites = (path: string, body: object) => small.call(`/api/v1/${path}`, { jwt: person, body });
  const stored = async () => (await syncedOps(person, small)).length;

  async function fillAsAgent() {
    for (let i = 0; i < LIMIT; i++) {
      const made = await write('tasks', { title: `Filler ${i}`, description: 'x' }, { 'Idempotency-Key': `filler-${i}` });
      if (made.status !== 201) return { made, count: i };
    }
    throw new Error('the agent was never refused');
  }

  beforeEach(async () => {
    small = await startWorker('agents-small', { AGENT_CLIENT_IDS: AGENT_CLIENT, MAX_OPS_PER_USER: String(LIMIT), ACCESS_ALLOWED_EMAILS: 'alice@example.com,bob@example.com' });
    person = await small.person('alice@example.com');
    service = await small.service(AGENT_CLIENT);
    await small.call('/api/v1/me', { jwt: person });
    const { id } = (await personWrites('agents', { name: 'Night watch' })).json;
    key = (await personWrites(`agents/${id}/tokens`, { name: 'cron' })).json.secret;
  });
  afterEach(async () => {
    await small.stop();
    service = await worker.service(AGENT_CLIENT);
  });

  it('leaves a fifth of them to the person, and says so', async () => {
    const theirs = (await personWrites('tasks', { title: 'By a person' })).json.id;
    const { made: refused, count } = await fillAsAgent();
    expect([refused.status, refused.json.error.code]).toEqual([409, 'limit_ops_total']);
    expect(refused.json.error.message).toMatch(/80%.*kept for the person/);

    const full = await stored();
    expect(full).toBeLessThanOrEqual(FOR_AGENTS);
    const titles = (await syncedOps(person, small)).filter((op) => op.field === 'title').map((op) => op.value);
    expect(titles).not.toContain(`Filler ${count}`);

    expect((await write('tasks', { title: 'Filler 0', description: 'x' }, { 'Idempotency-Key': 'filler-0' })).status).toBe(200);
    while ((await stored()) < FOR_AGENTS) expect((await personWrites('sync', { device: 'phone', cursor: 0, ops: [{ id: crypto.randomUUID(), entity: 'task', entityId: theirs, field: 'title', value: 'Edited', ts: Date.now(), device: 'phone' }] })).json.rejected).toEqual([]);
    expect((await write(`tasks/${theirs}/urgent`)).status).toBe(409);
    expect((await write(`tasks/${theirs}/comments`, { body: 'x' })).status).toBe(409);
    expect(await stored()).toBe(FOR_AGENTS);

    expect((await personWrites('tasks', { title: 'Still mine to write' })).status).toBe(201);
    expect(await stored()).toBeGreaterThan(FOR_AGENTS);
  });

  it('is counted for the personal tasks of someone who also shares, and has no limit inside the shared project', async () => {
    await small.call('/api/v1/me', { jwt: await small.person('bob@example.com') });
    const project = (await personWrites('projects', { name: 'Shared' })).json.id;
    expect((await personWrites(`projects/${project}/members`, { email: 'bob@example.com', role: 'editor' })).status).toBeLessThan(300);
    expect((await fillAsAgent()).made.status).toBe(409);
    expect((await personWrites('tasks', { title: 'Still mine to write' })).status).toBe(201);

    for (let i = 0; i < 20; i++) expect((await write('tasks', { title: `Shared ${i}`, project_id: project })).status).toBe(201);
  });
});
