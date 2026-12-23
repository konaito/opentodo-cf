import { AGENT_SHARE_OF_OPS, type ScanPosition } from '../do/scopeStorage.ts';
import { listUserProjectAccess } from '../directory.ts';
import { createSyncOpsForCreate, getProjectScopeStub, getUserSyncStub, SyncCoordinator } from '../sync/coordinator.ts';
import { AGENT_DEVICE_PREFIX } from '../sync/schema.ts';
import type { Env, JsonObject } from '../types.ts';
import { fromBase64Url, nameId, randomId, sha256Hex, toBase64Url } from '../utils.ts';
import { InputError, isId, isSealedTask, isSealedText, memoView, type NewTask, TASK_LIST_FIELDS, taskDetail, taskSummary } from './input.ts';
import type { AgentCaller } from './store.ts';

const EXAMINED_PER_REQUEST = 200;
const SCOPES_PER_REQUEST = 10;
const MEMOS_SHOWN = 50;
export const MAX_PAGE = 100;

export type Refusal = { status: 400 | 403 | 404 | 409 | 410; code: string; message: string };
export type Outcome<T> = { ok: true; value: T; isNew?: boolean } | { ok: false; refusal: Refusal };

export interface Page {
  limit: number;
  cursor?: string;
}

type Fields = Record<string, unknown>;

const refuse = (status: Refusal['status'], code: string, message: string): { ok: false; refusal: Refusal } => ({ ok: false, refusal: { status, code, message } });
const TASK_NOT_FOUND = refuse(404, 'not_found', 'task not found');
const isGone = (doc: Fields) => doc.deleted_at !== undefined && doc.deleted_at !== null;
const isDone = (doc: Fields) => doc.completed_at !== undefined && doc.completed_at !== null;

function encodeCursor(scope: string, at: ScanPosition | null): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify([scope, at?.value ?? null, at?.row ?? null])));
}

function decodeCursor(cursor: string): { scope: string; before?: ScanPosition } {
  try {
    const [scope, value, row] = JSON.parse(new TextDecoder().decode(fromBase64Url(cursor)));
    if (typeof scope !== 'string') throw new Error('scope');
    if (value === null && row === null) return { scope };
    if (typeof value !== 'string' || !Number.isSafeInteger(row)) throw new Error('position');
    return { scope, before: { value, row } };
  } catch {
    throw new InputError('cursor: must be the next value of the page before');
  }
}

export class AgentActions {
  private readonly coordinator: SyncCoordinator;
  private readonly device: string;

  constructor(
    private readonly env: Env,
    private readonly agent: AgentCaller,
  ) {
    this.coordinator = new SyncCoordinator(env);
    this.device = `${AGENT_DEVICE_PREFIX}${agent.agentId}`;
  }

  private get ownerId(): string {
    return this.agent.owner.id;
  }

  private stubOf(projectId: string | null) {
    return projectId ? getProjectScopeStub(projectId) : getUserSyncStub(this.ownerId);
  }

  private async sharedProjects(): Promise<string[]> {
    return (await listUserProjectAccess(this.env.DB, this.ownerId)).map((row) => row.project_id).sort();
  }

  async listTasks(page: Page, filter: { projectId?: string; urgent: boolean }): Promise<{ tasks: JsonObject[]; next: string | null }> {
    const shared = await this.sharedProjects();
    const scopes = filter.projectId === undefined ? ['', ...shared] : [shared.includes(filter.projectId) ? filter.projectId : ''];
    const by =
      filter.projectId !== undefined
        ? { over: 'project_id', value: JSON.stringify(filter.projectId) }
        : filter.urgent
          ? { over: 'priority', value: '1' }
          : { over: 'created_at' };
    const { found, next } = await this.scanScopes(scopes, page, { entity: 'task', ...by, absent: ['deleted_at', 'completed_at'], fields: TASK_LIST_FIELDS }, (task) => {
      return !isSealedTask(task) && (!filter.urgent || task.priority === 1);
    });
    return { tasks: found.map(taskSummary), next };
  }

  async listNames(entity: 'project' | 'label', page: Page): Promise<{ found: JsonObject[]; next: string | null }> {
    const scopes = entity === 'project' ? ['', ...(await this.sharedProjects())] : [''];
    const { found, next } = await this.scanScopes(
      scopes,
      page,
      { entity, over: 'name', absent: entity === 'project' ? ['deleted_at', 'archived'] : ['deleted_at'], fields: ['name'] },
      (doc) => !isSealedText(doc.name),
    );
    return { found: found.map((doc) => ({ id: doc.id, name: doc.name ?? '' })), next };
  }

  private async scanScopes(
    scopes: string[],
    page: Page,
    query: { entity: string; over: string; value?: string; absent: string[]; fields: string[] },
    keep: (doc: JsonObject) => boolean,
  ): Promise<{ found: JsonObject[]; next: string | null }> {
    const from = page.cursor === undefined ? { scope: '' } : decodeCursor(page.cursor);
    const remaining = page.cursor === undefined ? scopes : scopes.filter((scope) => scope >= from.scope);
    const found: JsonObject[] = [];
    let examined = 0;
    for (const [index, scope] of remaining.entries()) {
      if (index === SCOPES_PER_REQUEST || found.length >= page.limit || examined >= EXAMINED_PER_REQUEST) return { found, next: encodeCursor(scope, null) };
      const result = await this.stubOf(scope || null).scan({
        ...query,
        ...('before' in from && scope === from.scope ? { before: from.before } : {}),
        examine: EXAMINED_PER_REQUEST - examined,
        limit: page.limit - found.length,
      });
      examined += result.examined;
      found.push(...(result.found as JsonObject[]).filter(keep));
      if (result.next) return { found, next: encodeCursor(scope, result.next) };
    }
    return { found, next: null };
  }

  private async findTask(id: string): Promise<{ doc: Fields; projectId: string | null } | null> {
    if (!isId(id)) return null;
    const task = await this.coordinator.getEntity(this.ownerId, 'task', id);
    return task && !isGone(task.doc) && !isSealedTask(task.doc) ? task : null;
  }

  async readTask(id: string): Promise<Outcome<JsonObject>> {
    const task = await this.findTask(id);
    if (!task) return TASK_NOT_FOUND;
    const memos = await this.stubOf(task.projectId).scan({
      entity: 'comment',
      over: 'task_id',
      value: JSON.stringify(id),
      examine: EXAMINED_PER_REQUEST,
      limit: MEMOS_SHOWN,
      absent: ['deleted_at'],
      fields: ['body', 'created_at', 'agent_name'],
    });
    const comments = (memos.found as JsonObject[]).filter((memo) => !isSealedText(memo.body)).map(memoView);
    return { ok: true, value: { ...taskDetail(task.doc), comments: comments as unknown as JsonObject[string] } };
  }

  async createTask(task: NewTask, idempotencyKey: string | null): Promise<Outcome<JsonObject>> {
    const request = await this.requestOf('task', idempotencyKey, task);
    const earlier = await this.madeEarlier('task', request, taskDetail);
    if (earlier) return earlier;

    if (task.project_id !== undefined) {
      const project = await this.coordinator.getEntity(this.ownerId, 'project', task.project_id);
      if (!project || isGone(project.doc) || project.doc.archived === true) return refuse(400, 'invalid_input', 'project_id: no such project');
    }
    const labels = await Promise.all(task.labels.map((label) => getUserSyncStub(this.ownerId).getEntity('label', label)));
    const missing = task.labels.find((_, i) => !labels[i] || isGone(labels[i]));
    if (missing !== undefined) return refuse(400, 'invalid_input', `labels: no label ${missing}`);
    const now = Date.now();
    return this.create('task', request, { ...task, position: now, agent_name: this.agent.name }, now, taskDetail);
  }

  async addMemo(taskId: string, body: string, idempotencyKey: string | null): Promise<Outcome<JsonObject>> {
    const request = await this.requestOf('comment', idempotencyKey, { task_id: taskId, body });
    const earlier = await this.madeEarlier('comment', request, memoView);
    if (earlier) return earlier;

    const task = await this.findTask(taskId);
    if (!task) return TASK_NOT_FOUND;
    if (isDone(task.doc)) return refuse(409, 'task_completed', 'the task is completed');
    return this.create('comment', request, { task_id: taskId, author_id: this.ownerId, body, agent_name: this.agent.name }, Date.now(), memoView);
  }

  async markUrgent(id: string): Promise<Outcome<JsonObject>> {
    const task = await this.findTask(id);
    if (!task) return TASK_NOT_FOUND;
    if (isDone(task.doc)) return refuse(409, 'task_completed', 'the task is completed');
    if (task.doc.priority === 1) return { ok: true, value: taskDetail(task.doc) };
    const ts = Date.now();
    const written = await this.coordinator.applyStrict(this.ownerId, [{ id: randomId('op'), entity: 'task', entityId: id, field: 'priority', value: 1, ts, device: this.device }], {
      fromAgent: true,
    });
    if (!written.ok) return this.refusedWrite(written);
    const after = await this.findTask(id);
    if (!after) return TASK_NOT_FOUND;
    if (after.doc.priority !== 1) return refuse(409, 'conflict', 'a later change to the priority won');
    return { ok: true, value: taskDetail(after.doc) };
  }

  private async requestOf(entity: 'task' | 'comment', idempotencyKey: string | null, content: object): Promise<{ id: string; digest: string; isRepeatable: boolean }> {
    const id = idempotencyKey === null ? randomId(entity.slice(0, 3)) : await nameId(entity, `${this.agent.agentId}\0${idempotencyKey}`);
    return { id, digest: await sha256Hex(`${id}\0${JSON.stringify(content)}`), isRepeatable: idempotencyKey !== null };
  }

  private async madeEarlier(entity: 'task' | 'comment', request: { id: string; digest: string; isRepeatable: boolean }, view: (doc: Fields) => JsonObject): Promise<Outcome<JsonObject> | null> {
    if (!request.isRepeatable) return null;
    const found = await this.coordinator.getEntity(this.ownerId, entity, request.id);
    if (!found) return null;
    const first = await this.stubOf(found.projectId).creationOpId(entity, request.id, this.device);
    if (first !== request.digest) return refuse(409, 'idempotency_conflict', 'this Idempotency-Key was used for another request');
    if (isGone(found.doc)) return refuse(410, 'gone', 'what this Idempotency-Key made was deleted, and is not made again');
    return { ok: true, value: view(found.doc), isNew: false };
  }

  private async create(
    entity: 'task' | 'comment',
    request: { id: string; digest: string; isRepeatable: boolean },
    fields: Fields,
    now: number,
    view: (doc: Fields) => JsonObject,
  ): Promise<Outcome<JsonObject>> {
    const { id, digest } = request;
    const ops = createSyncOpsForCreate(entity, id, fields, now).map((op) => ({ ...op, device: this.device }));
    const written = await this.coordinator.applyStrict(this.ownerId, [...ops, { id: digest, entity, entityId: id, field: 'created_at', value: now, ts: now, device: this.device }], {
      fromAgent: true,
      createOnly: { entity, entityId: id },
    });
    if (!written.ok) return this.refusedWrite(written);
    if (written.alreadyCreated) return (await this.madeEarlier(entity, request, view)) ?? refuse(410, 'gone', 'what this Idempotency-Key made was deleted, and is not made again');
    const made = await this.coordinator.getEntity(this.ownerId, entity, id);
    return { ok: true, value: view(made?.doc ?? { id, ...fields, created_at: now }), isNew: true };
  }

  private refusedWrite({ reason, detail }: { reason: string; detail?: string }) {
    if (reason === 'forbidden') return refuse(403, 'forbidden', 'the owner of the key cannot write here');
    if (reason === 'limit_ops_total') return refuse(409, reason, `agents may fill ${AGENT_SHARE_OF_OPS * 100}% of the changes this account can store, and that is full; the rest is kept for the person. The operator can raise limits.opsPerUser`);
    return refuse(400, reason, detail ?? reason);
  }
}
