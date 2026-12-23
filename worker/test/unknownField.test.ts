import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCHEMA_ENTITIES } from '../src/sync/generatedSchema.ts';
import { isUnknownName } from '../src/sync/schema.ts';
import { startWorker, type TestWorker } from './fixtures/startWorker.ts';

let worker: TestWorker;
let alice: string;
let bob: string;

let made = 0;
const op = (more: Record<string, unknown> = {}) => ({
  id: `uf-${++made}`,
  entity: 'task',
  entityId: 'uf-task',
  field: 'title',
  value: 'Kept',
  ts: Date.now(),
  device: 'new-screen',
  ...more,
});
const push = (jwt: string, ops: unknown[]) =>
  worker.call('/api/v1/sync', { jwt, body: { device: 'new-screen', cursor: 0, ops, features: ['invalid_ops'] } });

beforeAll(async () => {
  worker = await startWorker('unknown-field');
  alice = await worker.person('alice@example.com');
  bob = await worker.person('bob@example.com');
  await worker.call('/api/v1/me', { jwt: alice });
  await worker.call('/api/v1/me', { jwt: bob });
});

afterAll(async () => {
  await worker?.stop();
});

describe('a change that names something this server does not know', () => {
  it.each([
    ['a field', { field: 'a_later_field', value: 'x' }],
    ['a field set to null', { field: 'a_later_field', value: null }],
    ['a field of a family', { field: 'later.some-id_1', value: { any: 1 } }],
    ['a field named like a built-in of the language', { field: 'constructor', value: null }],
    ['an entity', { entity: 'later_entity', field: 'name' }],
    ['an entity named like a built-in of the language', { entity: 'constructor', field: 'name' }],
  ])('is refused alone as unknown_field: %s', async (_what, named) => {
    const unknown = op(named);
    const res = await push(alice, [op(), unknown, op({ field: 'priority', value: 2 })]);
    expect([res.status, res.json?.applied, res.json?.rejected]).toEqual([200, 2, [{ id: unknown.id, reason: 'unknown_field' }]]);
  });

  it.each([
    ['a value of the wrong shape', { field: 'priority', value: 9 }],
    ['a field name with a space', { field: 'a later field' }],
    ['a field name in capitals', { field: 'ALater' }],
    ['a family without an id', { field: 'fields.' }],
    ['a family id that is too long', { field: `fields.${'x'.repeat(65)}` }],
    ['an empty field name', { field: '' }],
    ['a field name that is too long', { field: 'x'.repeat(65) }],
    ['a field name that is not text', { field: 7 }],
    ['an entity name with a space', { entity: 'later entity' }],
    ['no entity', { entity: undefined }],
    ['an unknown field without a value', { field: 'a_later_field', value: undefined }],
    ['an unknown field over the largest value', { field: 'a_later_field', value: 'x'.repeat(256 * 1024) }],
    ['an unknown field without an entity id', { field: 'a_later_field', entityId: '' }],
    ['an unknown field without a device', { field: 'a_later_field', device: '' }],
    ['an unknown field with a broken time', { field: 'a_later_field', ts: -1 }],
    ['an unknown field from a device only the server may use', { field: 'a_later_field', device: 'server' }],
  ])('stays invalid_input: %s', async (_what, broken) => {
    const bad = op(broken);
    const res = await push(alice, [bad, op()]);
    expect([res.status, res.json?.applied, res.json?.rejected]).toEqual([200, 1, [{ id: bad.id, reason: 'invalid_input' }]]);
  });

  it('is unknown_field in a shared project too, and the rest of the batch reaches it', async () => {
    const project = op({ entity: 'project', entityId: 'uf-shared', field: 'name', value: 'Shared' });
    const task = op({ entityId: 'uf-shared-task', field: 'project_id', value: 'uf-shared' });
    expect((await push(alice, [project, task])).json.applied).toBe(2);
    expect((await worker.call('/api/v1/projects/uf-shared/members', { jwt: alice, body: { email: 'bob@example.com', role: 'editor' } })).status).toBe(201);
    const unknown = op({ entityId: 'uf-shared-task', field: 'a_later_field' });
    const res = await push(bob, [unknown, op({ entityId: 'uf-shared-task', value: 'From Bob' })]);
    expect([res.json.applied, res.json.rejected]).toEqual([1, [{ id: unknown.id, reason: 'unknown_field' }]]);
  });

  it('leaves the answers of the REST routes as they were', async () => {
    const created = await worker.call('/api/v1/tasks', { jwt: alice, body: { title: 'By REST' } });
    expect(created.status).toBe(201);
    const answers = [
      await worker.call('/api/v1/tasks', { jwt: alice, body: { title: 'x', a_later_field: 'x' } }),
      await worker.call(`/api/v1/tasks/${created.json.id}`, { method: 'PATCH', jwt: alice, body: { a_later_field: 'x' } }),
    ];
    for (const { status, json } of answers) {
      expect([status, json.error.code, json.error.message]).toEqual([400, 'invalid_input', 'unknown field task.a_later_field']);
    }
  });
});

it('answers a REST field named like a built-in of the language as any unknown field', async () => {
  const res = await worker.call('/api/v1/tasks', { jwt: alice, body: { title: 'x', constructor: 'x' } });
  expect([res.status, res.json?.error?.code]).toEqual([400, 'invalid_input']);
});

describe('isUnknownName', () => {
  it('accepts the form of every name of the schema when the rest of the server does not know it', () => {
    const names = Object.entries(SCHEMA_ENTITIES).flatMap(([entity, fields]) => Object.keys(fields).map((field) => ({ entity, field })));
    expect(names.length).toBeGreaterThan(100);
    expect(names.filter(({ entity, field }) => !isUnknownName(op({ entity: `x_${entity}`, field })))).toEqual([]);
    expect(names.filter(({ entity, field }) => isUnknownName(op({ entity, field })))).toEqual([]);
  });
});
