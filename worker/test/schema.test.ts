import { describe, expect, it } from 'vitest';
import { canWriteRole, fieldShape, isReservedDevice, stampCompletedBy, validateOp, wins } from '../src/sync/schema.ts';

describe('Sync schema and LWW rules', () => {
  it('validates all generated entity shapes and field families', () => {
    expect(fieldShape('task', 'title')).toBe('string');
    expect(fieldShape('task', 'priority')).toBe('number');
    expect(fieldShape('task', 'fields.custom_1')).toBe('json|null');
    expect(fieldShape('task', 'appends.app_1')).toBe('string');
    expect(fieldShape('comment', 'reactions.user_1')).toBe('string[]');
    expect(fieldShape('task', 'unknown_field')).toBeNull();
  });

  it('validates op invariants and limits', () => {
    const valid = validateOp({
      id: 'op1',
      entity: 'task',
      entityId: 't1',
      field: 'title',
      value: 'Buy milk',
      ts: 1700000000000,
      device: 'dev1',
    });
    expect(valid.ok).toBe(true);

    const badPriority = validateOp({
      id: 'op2',
      entity: 'task',
      entityId: 't1',
      field: 'priority',
      value: 9,
      ts: 1700000000000,
      device: 'dev1',
    });
    expect(badPriority.ok).toBe(false);

    const oversizedDoc = validateOp({
      id: 'op3',
      entity: 'task',
      entityId: 't1',
      field: 'notes_doc',
      value: 'x'.repeat(260 * 1024),
      ts: 1700000000000,
      device: 'dev1',
    });
    expect(oversizedDoc.ok).toBe(false);
  });

  it('resolves LWW tie-breaks deterministically by (ts, device)', () => {
    expect(wins(101, 'a', 100, 'z')).toBe(true);
    expect(wins(100, 'b', 100, 'a')).toBe(true);
    expect(wins(100, 'a', 100, 'a')).toBe(false);
    expect(wins(99, 'z', 100, 'a')).toBe(false);
  });

  it('enforces reserved devices and project sharing roles', () => {
    expect(isReservedDevice('server')).toBe(true);
    expect(isReservedDevice('agent:123')).toBe(true);
    expect(isReservedDevice('browser-uuid')).toBe(false);

    expect(canWriteRole('viewer', 'task', 'title')).toBe(false);
    expect(canWriteRole('editor', 'task', 'title')).toBe(true);
    expect(canWriteRole('editor', 'project', 'name')).toBe(false);
    expect(canWriteRole('editor', 'project', 'description')).toBe(true);
    expect(canWriteRole('admin', 'project', 'name')).toBe(true);
    expect(canWriteRole('admin', 'project', 'deleted_at')).toBe(false);
    expect(canWriteRole('owner', 'project', 'deleted_at')).toBe(true);
  });

  it('stamps completed_by on REST completed_at changes when omitted', async () => {
    const ops = await stampCompletedBy('u1', [
      { id: 'op1', entity: 'task', entityId: 't1', field: 'completed_at', value: 123456, ts: 123456, device: 'server' },
    ]);
    expect(ops).toHaveLength(2);
    expect(ops[1].field).toBe('completed_by');
    expect(ops[1].value).toBe('u1');
  });
});
