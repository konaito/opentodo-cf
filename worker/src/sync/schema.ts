import { CONTENT_FIELDS, CONTENT_PREFIXES, FIELD_PREFIXES, SCHEMA_ENTITIES, type FieldShape } from './generatedSchema.ts';
import type { JsonValue, ProjectRole, Rejection, WireOp } from '../types.ts';
import { nameId } from '../utils.ts';

export { CONTENT_FIELDS, CONTENT_PREFIXES, FIELD_PREFIXES, SCHEMA_ENTITIES };

export const MAX_OPS_PER_REQUEST = 1000;
export const MAX_VALUE_BYTES = 64 * 1024;
export const MAX_DOC_BYTES = 256 * 1024;
export const MAX_ID_LEN = 64;
export const MAX_BLOCKED_BY = 50;
export const MAX_MANUAL_ORDER = 500;
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
export const MAX_PULL_BYTES = 4 * 1024 * 1024;
export const TRASH_RETENTION_DAYS = 30;
export const SERVER_DEVICE = 'server';
export const AGENT_NAME = 'agent_name';
export const AGENT_DEVICE_PREFIX = 'agent:';

export const PLURAL_TO_ENTITY: Record<string, string> = {
  projects: 'project',
  tasks: 'task',
  labels: 'label',
  views: 'view',
  reminders: 'reminder',
  sections: 'section',
  fields: 'field',
  rules: 'rule',
  frames: 'frame',
  slots: 'slot',
  notes: 'note',
  objectives: 'objective',
  goals: 'goal',
  goal_links: 'goal_link',
  goal_metric_entries: 'goal_metric_entry',
};

export const ENTITY_TO_PLURAL: Record<string, string> = Object.fromEntries(
  Object.entries(PLURAL_TO_ENTITY).map(([plural, entity]) => [entity, plural]),
);

export const PURGEABLE = new Set(['task', 'project', 'note']);
export const PROJECT_CHILD = new Set(['task', 'section', 'field', 'note', 'rule', 'form']);
export const UNIQUE_ID_ENTITIES = new Set([
  'project',
  'rule',
  'frame',
  'slot',
  'theme',
  'objective',
  'memory',
  'goal',
  'goal_link',
  'goal_metric_entry',
]);
export const DOC_FIELDS = new Set(['task\0notes_doc', 'project\0notes_doc', 'note\0notes_doc']);

export function isDocField(entity: string, field: string): boolean {
  return DOC_FIELDS.has(`${entity}\0${field}`);
}

export function isCompactField(entity: string, field: string): boolean {
  if (isDocField(entity, field)) return true;
  if ((entity === 'task' || entity === 'project' || entity === 'note') && field === 'description') return true;
  if ((entity === 'task' || entity === 'note') && field.startsWith('appends.')) return true;
  return false;
}

const RESERVED_PREFIXES = ['agent:', 'caldav:', 'public:', 'issues:', 'page:', 'rule:', 'calsync:', 'a2a:'];
export function isReservedDevice(device: string): boolean {
  if (device === SERVER_DEVICE || device.startsWith('server:')) return true;
  return RESERVED_PREFIXES.some((p) => device.startsWith(p));
}

export function isServerDevice(device: string): boolean {
  return device === SERVER_DEVICE || device.startsWith('server:') || device.startsWith('rule:');
}

export function wins(tsA: number, devA: string, tsB: number, devB: string): boolean {
  return tsA > tsB || (tsA === tsB && devA > devB);
}

const FAMILY_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function fieldShape(entity: string, field: string): FieldShape | null {
  if (!Object.hasOwn(SCHEMA_ENTITIES, entity)) return null;
  const table = SCHEMA_ENTITIES[entity];
  if (Object.hasOwn(table, field)) return table[field];
  if (entity === 'task' && field.startsWith('fields.') && FAMILY_ID_RE.test(field.slice(7))) {
    return 'json|null';
  }
  if ((entity === 'task' || entity === 'note') && field.startsWith('appends.') && FAMILY_ID_RE.test(field.slice(8))) {
    return 'string';
  }
  if (entity === 'comment' && field.startsWith('reactions.') && FAMILY_ID_RE.test(field.slice(10))) {
    return 'string[]';
  }
  return null;
}

const FORM_PUBLISH_FIELDS = new Set([
  'redirect_url',
  'origins',
  'presets',
  'attachments',
  'logo',
  'brand',
  'intro',
  'accent',
]);

export function canWriteRole(role: ProjectRole | '', entity: string, field: string): boolean {
  switch (role) {
    case 'owner':
      return true;
    case 'admin':
      return (
        entity === 'task' ||
        entity === 'section' ||
        entity === 'field' ||
        entity === 'note' ||
        entity === 'rule' ||
        entity === 'form' ||
        (entity === 'project' && field !== 'deleted_at' && field !== 'workspace_id')
      );
    case 'editor':
      return (
        entity === 'task' ||
        entity === 'section' ||
        entity === 'field' ||
        entity === 'note' ||
        entity === 'rule' ||
        (entity === 'form' && !FORM_PUBLISH_FIELDS.has(field)) ||
        (entity === 'project' && (field === 'description' || field === 'notes_doc' || field === 'reusable' || field === 'aisles'))
      );
    default:
      return false;
  }
}

const ROLE_ORDER: Record<ProjectRole, number> = { viewer: 1, editor: 2, admin: 3, owner: 4 };
export function validMemberRole(role: string): role is ProjectRole {
  return role === 'viewer' || role === 'editor' || role === 'admin';
}
export function higherRole(a: ProjectRole, b: ProjectRole): boolean {
  return ROLE_ORDER[a] > ROLE_ORDER[b];
}

export function canGrantRole(actorRole: ProjectRole, grantedRole: ProjectRole): boolean {
  if (actorRole === 'owner') return validMemberRole(grantedRole);
  if (actorRole === 'admin') return grantedRole === 'viewer' || grantedRole === 'editor';
  return false;
}

const enc = new TextEncoder();

export function validateOp(op: unknown): { ok: true; op: WireOp; valueJson: string; byteLength: number } | { ok: false; error: string } {
  if (!op || typeof op !== 'object') return { ok: false, error: 'op must be an object' };
  const o = op as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id || o.id.length > MAX_ID_LEN) return { ok: false, error: 'invalid op.id' };
  if (typeof o.entity !== 'string' || !SCHEMA_ENTITIES[o.entity]) return { ok: false, error: `unknown entity ${String(o.entity)}` };
  if (typeof o.entityId !== 'string' || !o.entityId || o.entityId.length > MAX_ID_LEN) return { ok: false, error: 'invalid op.entityId' };
  if (typeof o.field !== 'string' || !o.field) return { ok: false, error: 'invalid op.field' };
  const shape = fieldShape(o.entity, o.field);
  if (!shape) return { ok: false, error: `unknown field ${o.entity}.${o.field}` };
  if (typeof o.device !== 'string' || !o.device || o.device.length > MAX_ID_LEN) return { ok: false, error: 'invalid op.device' };
  if (typeof o.ts !== 'number' || !Number.isFinite(o.ts) || o.ts < 0 || !Number.isInteger(o.ts)) return { ok: false, error: 'invalid op.ts' };
  if (o.value === undefined) return { ok: false, error: 'missing op.value' };

  const valCheck = validateFieldValue(o.entity, o.field, shape, o.value);
  if (valCheck) return { ok: false, error: `${o.entity}.${o.field}: ${valCheck}` };

  const valueJson = JSON.stringify(o.value);
  const byteLength = enc.encode(valueJson).length;
  const maxBytes = isDocField(o.entity, o.field) ? MAX_DOC_BYTES : MAX_VALUE_BYTES;
  if (byteLength > maxBytes) {
    return { ok: false, error: `${o.entity}.${o.field}: value exceeds ${maxBytes} bytes` };
  }

  return {
    ok: true,
    op: {
      id: o.id,
      entity: o.entity,
      entityId: o.entityId,
      field: o.field,
      value: o.value as JsonValue,
      ts: o.ts,
      device: o.device,
    },
    valueJson,
    byteLength,
  };
}

const ENTITY_NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;
const FIELD_NAME_RE = /^[a-z][a-z0-9_]{0,63}(\.[A-Za-z0-9_-]{1,64})?$/;

export function isUnknownName(op: unknown): boolean {
  if (!op || typeof op !== 'object') return false;
  const { id, entity, entityId, field, value, ts, device } = op as Record<string, unknown>;
  const isId = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= MAX_ID_LEN;
  return (
    typeof entity === 'string' &&
    ENTITY_NAME_RE.test(entity) &&
    typeof field === 'string' &&
    FIELD_NAME_RE.test(field) &&
    fieldShape(entity, field) === null &&
    isId(id) &&
    isId(entityId) &&
    isId(device) &&
    !isReservedDevice(device) &&
    Number.isInteger(ts) &&
    (ts as number) >= 0 &&
    value !== undefined &&
    enc.encode(JSON.stringify(value)).length <= MAX_DOC_BYTES
  );
}

export function splitUnknownNames(ops: WireOp[]): { known: WireOp[]; refused: Rejection[] } {
  const known: WireOp[] = [];
  const refused: Rejection[] = [];
  for (const op of ops) {
    if (isUnknownName(op)) refused.push({ id: op.id, reason: 'unknown_field' });
    else known.push(op);
  }
  return { known, refused };
}

function validateFieldValue(entity: string, field: string, shape: FieldShape, value: unknown): string | null {
  if (value === null) {
    return shape.endsWith('|null') ? null : 'cannot be null';
  }
  const base = shape.replace(/\|null$/, '');
  switch (base) {
    case 'string':
      if (typeof value !== 'string') return 'must be a string';
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'must be a finite number';
      if (entity === 'task' && field === 'priority' && (!Number.isInteger(value) || value < 1 || value > 4)) {
        return 'priority must be 1..4';
      }
      if (entity === 'task' && field === 'estimate_minutes' && (!Number.isInteger(value) || value < 1 || value > 10080)) {
        return 'estimate_minutes must be 1..10080';
      }
      if ((field === 'created_at' || field === 'completed_at' || field === 'deleted_at') && value < 0) {
        return 'timestamp must be >= 0';
      }
      break;
    case 'boolean':
      if (typeof value !== 'boolean') return 'must be a boolean';
      break;
    case 'string[]':
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || v.length > MAX_ID_LEN)) {
        return 'must be an array of strings';
      }
      if (entity === 'task' && field === 'blocked_by' && value.length > MAX_BLOCKED_BY) {
        return `blocked_by accepts at most ${MAX_BLOCKED_BY} entries`;
      }
      if ((field === 'manual_order' || field === 'today_manual_order') && value.length > MAX_MANUAL_ORDER) {
        return `manual_order accepts at most ${MAX_MANUAL_ORDER} entries`;
      }
      break;
    case 'array':
      if (!Array.isArray(value)) return 'must be an array';
      break;
    case 'json':
      break;
  }
  return null;
}

export async function stampCompletedBy(userId: string, ops: WireOp[]): Promise<WireOp[]> {
  const has = new Set<string>();
  const creates = new Set<string>();
  for (const op of ops) {
    if (op.entity !== 'task') continue;
    if (op.field === 'completed_by') has.add(op.entityId);
    if (op.field === 'created_at') creates.add(op.entityId);
  }
  const extra: WireOp[] = [];
  for (const op of ops) {
    if (op.entity !== 'task' || op.field !== 'completed_at' || has.has(op.entityId)) continue;
    const done = op.value !== null && op.value !== undefined;
    if (!done && creates.has(op.entityId)) continue;
    has.add(op.entityId);
    extra.push({
      id: await nameId('completed_by', op.id),
      entity: 'task',
      entityId: op.entityId,
      field: 'completed_by',
      value: done ? userId : null,
      ts: op.ts,
      device: op.device,
    });
  }
  return extra.length === 0 ? ops : [...ops, ...extra];
}

export function isV2Value(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith('v2:');
}

export function isV2Op(op: WireOp): boolean {
  return isV2Value(op.value);
}
