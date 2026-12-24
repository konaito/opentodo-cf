import type { JsonObject, JsonValue } from '../types.ts';

export const MAX_BODY_BYTES = 64 * 1024;
const MAX_TITLE = 500;
const MAX_DESCRIPTION = 20_000;
const MAX_MEMO = 10_000;
const MAX_LABELS = 20;
const MAX_ZONE = 64;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

export class InputError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 = 400,
  ) {
    super(message);
  }
}

export interface NewTask {
  title: string;
  description?: string;
  priority: number;
  due?: { date: string; time?: string; tz?: string };
  project_id?: string;
  labels: string[];
  area_id?: string;
}

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

function onlyFields(value: unknown, allowed: string[], at = ''): Fields {
  if (!isFields(value)) throw new InputError(`${at || 'the body'} must be a JSON object`);
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  if (unknown !== undefined) {
    throw new InputError(`${at}${at && '.'}${unknown.slice(0, 64)}: an agent cannot set this; allowed: ${allowed.join(', ') || 'nothing'}`);
  }
  return value;
}

function textIn(value: unknown, at: string, max: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new InputError(`${at}: must be text`);
  if ([...value].length > max) throw new InputError(`${at}: must be at most ${max} characters`);
  return value;
}

function dueIn(value: unknown): NewTask['due'] {
  const due = onlyFields(value, ['date', 'time', 'tz'], 'due');
  const { date, time, tz } = due;
  if (typeof date !== 'string' || !DATE.test(date) || !isRealDate(date)) throw new InputError('due.date: must be a date that exists, "YYYY-MM-DD"');
  if (time !== undefined && (typeof time !== 'string' || !TIME.test(time))) throw new InputError('due.time: must be "HH:MM", 00:00 to 23:59');
  if (tz !== undefined && (typeof tz !== 'string' || !isZone(tz))) throw new InputError('due.tz: must be an IANA time zone, such as "Asia/Tokyo"');
  if (tz !== undefined && time === undefined) throw new InputError('due.tz: needs due.time');
  return { date, ...(time === undefined ? {} : { time }), ...(tz === undefined ? {} : { tz }) } as NewTask['due'];
}

function isRealDate(date: string): boolean {
  const at = Date.parse(`${date}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(date);
}

function isZone(tz: string): boolean {
  if (tz.length > MAX_ZONE || !/^[A-Za-z]/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);

export function newTaskIn(body: unknown): NewTask {
  const input = onlyFields(body, ['title', 'description', 'priority', 'due', 'project_id', 'labels', 'area_id']);
  const title = textIn(input.title, 'title', MAX_TITLE).trim();
  if (CONTROL.test(title)) throw new InputError('title: must be one line');
  const { priority = 4, labels = [] } = input;
  if (typeof priority !== 'number' || ![1, 2, 3, 4].includes(priority)) throw new InputError('priority: must be 1, 2, 3 or 4');
  if (!Array.isArray(labels) || labels.length > MAX_LABELS || !labels.every(isId)) throw new InputError(`labels: must be a list of at most ${MAX_LABELS} label ids`);
  if (input.project_id !== undefined && !isId(input.project_id)) throw new InputError('project_id: must be a project id');
  if (input.area_id !== undefined && !isId(input.area_id)) throw new InputError('area_id: must be an area id');
  return {
    title,
    ...(input.description === undefined || input.description === '' ? {} : { description: textIn(input.description, 'description', MAX_DESCRIPTION) }),
    priority,
    ...(input.due === undefined ? {} : { due: dueIn(input.due) }),
    ...(input.project_id === undefined ? {} : { project_id: input.project_id as string }),
    labels: [...new Set(labels as string[])],
    ...(input.area_id === undefined ? {} : { area_id: input.area_id as string }),
  };
}

export const memoIn = (body: unknown): string => textIn(onlyFields(body, ['body']).body, 'body', MAX_MEMO).trim();

export function nothingIn(body: unknown): void {
  if (body !== undefined) onlyFields(body, []);
}

export function idempotencyKeyIn(header: string | undefined): string | null {
  if (header === undefined) return null;
  if (!/^[\x21-\x7e]{1,200}$/.test(header)) throw new InputError('Idempotency-Key: must be 1 to 200 visible ASCII characters');
  return header;
}

export async function readBody(req: Request): Promise<unknown> {
  const tooLarge = () => new InputError(`the body must be at most ${MAX_BODY_BYTES} bytes`, 413);
  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_BODY_BYTES) throw tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw tooLarge();
    chunks.push(chunk);
  }
  if (size === 0) return undefined;
  try {
    return JSON.parse(await new Blob(chunks).text());
  } catch {
    throw new InputError('the body must be JSON');
  }
}

const TASK_SUMMARY = ['title', 'project_id', 'parent_id', 'priority', 'due', 'labels', 'created_at', 'completed_at', 'agent_name'] as const;
export const TASK_LIST_FIELDS: string[] = [...TASK_SUMMARY, 'area_id'];

const isSealed = (value: unknown) => typeof value === 'string' && /^enc:v\d+:/.test(value);
export const isSealedTask = (doc: Fields) => isSealed(doc.title) || isSealed(doc.description);
export const isSealedText = isSealed;

export function taskSummary(doc: Fields, area: string | null): JsonObject {
  return {
    id: doc.id as string,
    title: (doc.title ?? '') as JsonValue,
    project_id: (doc.project_id ?? null) as JsonValue,
    area_id: area,
    parent_id: (doc.parent_id ?? null) as JsonValue,
    priority: (doc.priority ?? 4) as JsonValue,
    due: (doc.due ?? null) as JsonValue,
    labels: (doc.labels ?? []) as JsonValue,
    created_at: (doc.created_at ?? 0) as JsonValue,
    completed_at: (doc.completed_at ?? null) as JsonValue,
    agent_name: (doc.agent_name || null) as JsonValue,
  };
}

export const taskDetail = (doc: Fields, area: string | null): JsonObject => ({ ...taskSummary(doc, area), description: (doc.description ?? '') as JsonValue });

export const memoView = (doc: Fields): JsonObject => ({
  id: doc.id as string,
  body: (doc.body ?? '') as JsonValue,
  created_at: (doc.created_at ?? 0) as JsonValue,
  agent_name: (doc.agent_name || null) as JsonValue,
});
