import type { Hono } from 'hono';
import type { AuthContextVars } from '../auth.ts';
import { requireAuth } from '../auth.ts';
import type { Env } from '../types.ts';

export type FailureReason = 'timeout' | 'unreachable' | 'refused' | 'unreadable' | 'misconfigured';

export interface WorkItem {
  id: string;
  lane: 'decide' | 'running';
  kind: 'approval' | 'review' | 'question' | 'failed' | 'run';
  title: string | null;
  question: string | null;
  error: string | null;
  runState: 'queued' | 'running' | null;
  source: { title: string; url: string | null } | null;
  repo: string | null;
  hookName: string | null;
  failures: number;
  failedAt: string | null;
  retryAt: string | null;
  request: { target: string; method: string; path: string; fields: { name: string; value: string }[] } | null;
  artifacts: string[];
  conversationUrl: string | null;
  url: string;
  createdAt: string | null;
  expiresAt: string | null;
}

export type ObservationView = { conversationsUrl: string | null } & (
  | { state: 'off' }
  | { state: 'failed'; reason: FailureReason }
  | { state: 'ready'; items: WorkItem[]; truncated: boolean }
);

type Fields = Record<string, unknown>;

const TIMEOUT_MS = 8_000;
const PAGE = 200;
const FAILED_WITHIN_MS = 7 * 24 * 60 * 60_000;
const INTERVENTION_KINDS = ['approval', 'review', 'question'] as const;

class ReadFailure extends Error {
  constructor(readonly reason: FailureReason) {
    super(reason);
  }
}

const isFields = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const time = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);
const fieldsIn = (v: unknown): Fields => (isFields(v) ? v : {});

function webUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    const { protocol, href } = new URL(v);
    return protocol === 'https:' || protocol === 'http:' ? href : null;
  } catch {
    return null;
  }
}

function serviceOrigin(v: string | undefined): string | null {
  const href = webUrl(v?.trim());
  if (href === null) return null;
  const { protocol, hostname, origin } = new URL(href);
  return protocol === 'https:' || hostname === '127.0.0.1' || hostname === 'localhost' ? origin : null;
}

async function readRows(origin: string, path: string, key: string, headers: Headers, signal: AbortSignal): Promise<Fields[]> {
  let status: number;
  let body: string;
  try {
    // Following a redirect would carry the service token to the login host.
    const res = await fetch(`${origin}${path}`, { headers, signal, redirect: 'manual' });
    status = res.status;
    body = await res.text();
  } catch {
    throw new ReadFailure(signal.aborted ? 'timeout' : 'unreachable');
  }
  if (status === 401 || status === 403 || (status >= 300 && status < 400)) throw new ReadFailure('refused');
  if (status >= 500) throw new ReadFailure('unreachable');
  if (status !== 200) throw new ReadFailure('unreadable');
  let rows: unknown;
  try {
    rows = fieldsIn(JSON.parse(body))[key];
  } catch {
    throw new ReadFailure('unreadable');
  }
  if (!Array.isArray(rows) || !rows.every((row) => isFields(row) && text(row.id) !== null)) throw new ReadFailure('unreadable');
  return rows as Fields[];
}

function requestOf(v: unknown): WorkItem['request'] {
  if (!isFields(v)) return null;
  const shown = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  const { body } = v;
  const fields = isFields(body)
    ? Object.entries(body).map(([name, value]) => ({ name, value: shown(value) }))
    : body === null || body === undefined
      ? []
      : [{ name: '', value: shown(body) }];
  return { target: text(v.target) ?? '', method: text(v.method) ?? '', path: text(v.path) ?? '', fields };
}

function sourceOf(v: unknown): WorkItem['source'] {
  if (!isFields(v)) return null;
  const title = text(v.title) ?? text(v.id);
  return title === null ? null : { title, url: webUrl(v.url) };
}

const urlsIn = (v: unknown): string[] => (Array.isArray(v) ? v.map(webUrl).filter((url) => url !== null) : []);

const repoOf = (row: Fields | undefined): string | null => text(fieldsIn(row?.resource).repo);

function interventionItem(row: Fields, run: Fields | undefined, origin: string): WorkItem | null {
  const kind = INTERVENTION_KINDS.find((k) => k === row.kind);
  if (!kind || row.status !== 'pending') return null;
  return {
    id: `intervention:${row.id}`,
    lane: 'decide',
    kind,
    title: text(row.title),
    question: text(row.question),
    error: null,
    runState: null,
    source: sourceOf(row.resource),
    repo: repoOf(row) ?? repoOf(run),
    hookName: text(fieldsIn(row.hook).name),
    failures: 0,
    failedAt: null,
    retryAt: null,
    request: requestOf(row.request),
    artifacts: urlsIn(row.artifactUrls),
    conversationUrl: webUrl(row.sessionUrl),
    url: `${origin}/inbox/${encodeURIComponent(String(row.id))}`,
    createdAt: text(row.createdAt),
    expiresAt: text(row.expiresAt),
  };
}

function hasFailed({ status, runState, nextCheckAt }: Fields): boolean {
  const checking = nextCheckAt !== null && nextCheckAt !== undefined;
  return status === 'failed' || (status === 'sent' && (runState === 'failed' || (runState === 'unknown' && !checking)));
}

function executionLane(row: Fields, now: number): Pick<WorkItem, 'lane' | 'kind' | 'runState'> | null {
  const { status, runState } = row;
  if (hasFailed(row)) {
    const at = Date.parse(String(row.updatedAt));
    return now - at <= FAILED_WITHIN_MS ? { lane: 'decide', kind: 'failed', runState: null } : null;
  }
  if (status === 'waiting' && row.approval === 'pending') return null;
  if (status === 'waiting' || status === 'pending' || status === 'sending') return { lane: 'running', kind: 'run', runState: 'queued' };
  if (status !== 'sent') return null;
  if (runState === 'queued') return { lane: 'running', kind: 'run', runState: 'queued' };
  if (runState === 'running' || runState === 'unknown') return { lane: 'running', kind: 'run', runState: 'running' };
  return null;
}

interface Work {
  row: Fields;
  failures: number;
}

const DID_NO_WORK: readonly unknown[] = ['skipped', 'cancelled', 'expired'];
const didWork = (row: Fields) => !DID_NO_WORK.includes(row.status) && row.runState !== 'cancelled';
// observation retries a run under the same id and clears startedAt until it is sent.
const lastTurn = (row: Fields) => Date.parse(time(row.startedAt) ?? time(row.updatedAt) ?? time(row.createdAt) ?? '') || 0;

function newestPerWork(rows: Fields[]): Work[] {
  const groups = new Map<string, Fields[]>();
  for (const row of rows) {
    const resource = text(fieldsIn(row.resource).id);
    const key = JSON.stringify(resource === null ? [row.id] : [row.hookId, resource]);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.values()].flatMap((group) => {
    const runs = group.filter(didWork).sort((a, b) => lastTurn(b) - lastTurn(a));
    if (runs.length === 0) return [];
    const other = runs.findIndex((row) => !hasFailed(row));
    return [{ row: runs[0], failures: other === -1 ? runs.length : other }];
  });
}

function executionItem({ row, failures }: Work, hookNames: ReadonlyMap<string, string | null>, origin: string, now: number): WorkItem | null {
  const placed = executionLane(row, now);
  if (!placed) return null;
  const failed = placed.kind === 'failed';
  const hookName = text(row.hookName) ?? hookNames.get(String(row.hookId)) ?? null;
  return {
    id: `execution:${row.id}`,
    ...placed,
    title: text(fieldsIn(row.resource).title) ?? hookName,
    question: null,
    error: failed ? (text(row.runError) ?? text(row.error) ?? text(row.checkError) ?? text(row.runErrorCode)) : null,
    source: sourceOf(row.resource),
    repo: repoOf(row),
    hookName,
    failures,
    // updatedAt also moves when observation checks a run that has already failed.
    failedAt: failed ? (time(row.runFinishedAt) ?? time(row.finishedAt) ?? time(row.updatedAt)) : null,
    retryAt: failed ? time(row.retryAt) : null,
    request: null,
    artifacts: urlsIn(row.artifactUrls),
    conversationUrl: webUrl(row.runUrl),
    url: `${origin}/executions/${encodeURIComponent(String(row.id))}`,
    createdAt: text(row.createdAt),
    expiresAt: null,
  };
}

async function readObservation(env: Env, now: number): Promise<ObservationView> {
  const conversationsUrl = serviceOrigin(env.YONABE_URL);
  if (!env.OBSERVATION_URL?.trim()) return { conversationsUrl, state: 'off' };
  const origin = serviceOrigin(env.OBSERVATION_URL);
  if (!origin || !env.OBSERVATION_CLIENT_ID?.trim() || !env.OBSERVATION_CLIENT_SECRET?.trim()) {
    return { conversationsUrl, state: 'failed', reason: 'misconfigured' };
  }
  const headers = new Headers({
    Accept: 'application/json',
    'CF-Access-Client-Id': env.OBSERVATION_CLIENT_ID.trim(),
    'CF-Access-Client-Secret': env.OBSERVATION_CLIENT_SECRET.trim(),
  });
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const [interventions, executions, hooks] = await Promise.all([
      readRows(origin, `/api/interventions?status=pending&limit=${PAGE}`, 'interventions', headers, signal),
      readRows(origin, `/api/executions?limit=${PAGE}`, 'executions', headers, signal),
      readRows(origin, '/api/hooks', 'hooks', headers, signal),
    ]);
    const hookNames = new Map(hooks.map((hook) => [String(hook.id), text(fieldsIn(hook.definition).name)]));
    const runs = new Map(executions.map((row) => [row.id, row]));
    const items = [
      ...interventions.map((row) => interventionItem(row, runs.get(row.executionId), origin)),
      ...newestPerWork(executions).map((work) => executionItem(work, hookNames, origin, now)),
    ].filter((item) => item !== null);
    return { conversationsUrl, state: 'ready', items, truncated: interventions.length === PAGE || executions.length === PAGE };
  } catch (err) {
    if (err instanceof ReadFailure) return { conversationsUrl, state: 'failed', reason: err.reason };
    throw err;
  }
}

export function registerObservationRoutes(app: Hono<{ Bindings: Env; Variables: AuthContextVars }>): void {
  app.get('/api/v1/my-turn', requireAuth, async (c) =>
    c.json(await readObservation(c.env, Date.now()), 200, { 'Cache-Control': 'no-store' }),
  );
}
