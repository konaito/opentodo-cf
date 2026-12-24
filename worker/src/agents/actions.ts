import { AREA_LEG, type AreaPosition, type AreaScanResult } from '../do/areaScan.ts';
import { AGENT_SHARE_OF_OPS, type ScanPosition } from '../do/scopeStorage.ts';
import { listUserProjectAccess } from '../directory.ts';
import { createSyncOpsForCreate, getProjectScopeStub, getUserSyncStub, SyncCoordinator } from '../sync/coordinator.ts';
import { AGENT_DEVICE_PREFIX } from '../sync/schema.ts';
import type { Env, JsonObject } from '../types.ts';
import { fromBase64Url, nameId, randomId, sha256Hex, toBase64Url } from '../utils.ts';
import { InputError, isId, isSealedTask, isSealedText, memoView, type NewTask, TASK_LIST_FIELDS, taskDetail, taskSummary } from './input.ts';
import { AreaReader, type PlacedTask } from './lineage.ts';
import type { AgentCaller } from './store.ts';
import { isArea, MAX_DEPTH, withArea, withProject } from './taskArea.ts';

const EXAMINED_PER_REQUEST = 200;
const SCOPES_PER_REQUEST = 10;
const MEMOS_SHOWN = 50;
const PARENTS_PER_REQUEST = 200;
const PROJECTS_PER_REQUEST = 200;
const PROJECTS_BELOW_AN_AREA = 200;
const BELOW = '/';
export const MAX_PAGE = 100;

export type Refusal = { status: 400 | 403 | 404 | 409 | 410; code: string; message: string };
export type Outcome<T> = { ok: true; value: T; isNew?: boolean } | { ok: false; refusal: Refusal };

export interface Page {
  limit: number;
  cursor?: string;
}

type Fields = Record<string, unknown>;
type Stored = { doc: Fields; projectId: string | null };

const viewMemo = async ({ doc }: Stored) => memoView(doc);

const refuse = (status: Refusal['status'], code: string, message: string): { ok: false; refusal: Refusal } => ({ ok: false, refusal: { status, code, message } });
const TASK_NOT_FOUND = refuse(404, 'not_found', 'task not found');
const isGone = (doc: Fields) => doc.deleted_at !== undefined && doc.deleted_at !== null;
const isDone = (doc: Fields) => doc.completed_at !== undefined && doc.completed_at !== null;

interface Place<At> {
  scope: string;
  before?: At;
}

interface CursorShape<At> {
  pack(at: At | null): unknown[];
  unpack(parts: unknown[]): At | null;
}

interface Scanned<Row, At> {
  found: Row[];
  at: At[];
  examined: number;
  next: At | null;
}

const byValue: CursorShape<ScanPosition> = {
  pack: (at) => [at?.value ?? null, at?.row ?? null],
  unpack(parts) {
    const [value, row] = parts;
    if (parts.length !== 2) throw new Error('shape');
    if (value === null && row === null) return null;
    if (typeof value !== 'string' || !Number.isSafeInteger(row)) throw new Error('position');
    return { value, row: row as number };
  },
};

const inArea = (area: string): CursorShape<AreaPosition> => ({
  pack: (at) => [area, at?.leg ?? null, at?.path.map(({ under, row }) => [under, row]) ?? null],
  unpack([of, leg, path, ...rest]) {
    if (of !== area || rest.length > 0) throw new Error('area');
    if (leg === null && path === null) return null;
    if ((leg !== AREA_LEG && !isId(leg)) || !Array.isArray(path) || path.length === 0 || path.length > MAX_DEPTH) throw new Error('position');
    return {
      leg,
      path: path.map((step) => {
        if (!Array.isArray(step) || !isId(step[0]) || !Number.isSafeInteger(step[1])) throw new Error('step');
        return { under: step[0], row: step[1] };
      }),
    };
  },
});

const encodeCursor = <At>(shape: CursorShape<At>, scope: string, at: At | null) => toBase64Url(new TextEncoder().encode(JSON.stringify([scope, ...shape.pack(at)])));

function decodeCursor<At>(shape: CursorShape<At>, cursor: string): Place<At> {
  try {
    const [scope, ...parts] = JSON.parse(new TextDecoder().decode(fromBase64Url(cursor)));
    if (typeof scope !== 'string') throw new Error('scope');
    const before = shape.unpack(parts);
    return before === null ? { scope } : { scope, before };
  } catch {
    throw new InputError('cursor: must be the next value of the page before');
  }
}

export class AgentActions {
  private readonly coordinator: SyncCoordinator;
  private readonly device: string;
  private shared: Promise<string[]> | undefined;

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

  private sharedProjects(): Promise<string[]> {
    this.shared ??= listUserProjectAccess(this.env.DB, this.ownerId).then((rows) => rows.map((row) => row.project_id).sort());
    return this.shared;
  }

  private async areaReader(): Promise<AreaReader> {
    return new AreaReader(getUserSyncStub(this.ownerId), getProjectScopeStub, new Set(await this.sharedProjects()), { parents: PARENTS_PER_REQUEST, projects: PROJECTS_PER_REQUEST });
  }

  async listTasks(page: Page, filter: { projectId?: string; areaId?: string; urgent: boolean }): Promise<{ tasks: JsonObject[]; next: string | null }> {
    const areas = await this.areaReader();
    if (filter.areaId !== undefined) {
      await areas.loadProjects([filter.areaId]);
      if (!isArea(filter.areaId, areas.index)) throw new InputError('area_id: no such area');
    }
    const keep = (task: JsonObject, area: string | null) =>
      !isSealedTask(task) && (!filter.urgent || task.priority === 1) && (filter.areaId === undefined || area === filter.areaId) ? [taskSummary(task, area)] : [];
    const { found, next } = await (filter.areaId !== undefined && filter.projectId === undefined
      ? this.scanArea(page, filter.areaId, areas, keep)
      : this.scanTasks(page, filter, areas, keep));
    return { tasks: found, next };
  }

  private async scanTasks(page: Page, filter: { projectId?: string; urgent: boolean }, areas: AreaReader, keep: (task: JsonObject, area: string | null) => JsonObject[]) {
    const shared = await this.sharedProjects();
    const scopes = filter.projectId === undefined ? ['', ...shared] : [shared.includes(filter.projectId) ? filter.projectId : ''];
    const by =
      filter.projectId !== undefined
        ? { over: 'project_id', value: JSON.stringify(filter.projectId) }
        : filter.urgent
          ? { over: 'priority', value: '1' }
          : { over: 'created_at' };
    return this.scanScopes(
      scopes,
      page,
      byValue,
      (scope, room) => this.stubOf(scope || null).scan({ entity: 'task', ...by, absent: ['deleted_at', 'completed_at'], fields: TASK_LIST_FIELDS, ...room }) as Promise<Scanned<JsonObject, ScanPosition>>,
      async (scope, tasks) => (await areas.areasOf(scope, tasks.map((task) => ({ task })))).map((area, i) => keep(tasks[i], area)),
    );
  }

  private async scanArea(page: Page, areaId: string, areas: AreaReader, keep: (task: JsonObject, area: string | null) => JsonObject[]) {
    const shared = await this.sharedProjects();
    const personal = getUserSyncStub(this.ownerId);
    const below = async (id: string) => {
      const projects = await personal.projectsBelow(id, MAX_DEPTH - 1 - areas.levelsBetween(id, areaId), PROJECTS_BELOW_AN_AREA);
      if (!projects) throw new InputError(`area_id: more than ${PROJECTS_BELOW_AN_AREA} projects, archived ones included, are below one project of this area; use project_id`);
      return projects;
    };
    const isBelowScope = (scope: string) => scope.endsWith(BELOW);
    return this.scanScopes(
      ['', ...shared.flatMap((id) => [id, `${id}${BELOW}`])].sort(),
      page,
      inArea(areaId),
      async (scope, room): Promise<Scanned<PlacedTask, AreaPosition>> => {
        const query = { absent: ['completed_at'], fields: TASK_LIST_FIELDS, ...room };
        if (scope === '') return personal.scanArea({ ...query, projects: shared.includes(areaId) ? [] : [areaId, ...(await below(areaId))], area: areaId }) as Promise<AreaScanResult>;
        const project = isBelowScope(scope) ? scope.slice(0, -BELOW.length) : scope;
        await areas.loadProjects([project]);
        const isInArea = areas.index.get(project) === areaId;
        if (!isBelowScope(scope)) return getProjectScopeStub(project).scanArea({ ...query, projects: isInArea ? [project] : [], area: areaId }) as Promise<AreaScanResult>;
        if (!isInArea) return { found: [], at: [], examined: 0, next: null };
        return personal.scanArea({ ...query, projects: await below(project) }) as Promise<AreaScanResult>;
      },
      async (scope, rows, at) => {
        const places = await areas.areasOf(isBelowScope(scope) ? '' : scope, rows);
        return places.map((area, i) => {
          const chain = [rows[i].task, ...rows[i].above!];
          const nearer = at[i].leg === AREA_LEG ? chain : chain.slice(0, -1);
          return nearer.some(({ project_id }) => project_id && areas.index.get(project_id as string)) ? [] : keep(rows[i].task, area);
        });
      },
    );
  }

  async listProjects(page: Page): Promise<{ found: JsonObject[]; next: string | null }> {
    const areas = await this.areaReader();
    const mayBeArea = (project: JsonObject) => project.flow_mode === 'area';
    return this.scanNames('project', ['', ...(await this.sharedProjects())], page, ['deleted_at', 'archived'], async (projects) => {
      await areas.loadProjects(projects.filter(mayBeArea).map((project) => project.id as string), true);
      const first = projects.find(mayBeArea);
      if (first && !areas.knowsProject(first.id as string)) await areas.loadProjects([first.id as string]);
      const firstUnknown = projects.findIndex((project) => mayBeArea(project) && !areas.knowsProject(project.id as string));
      const known = firstUnknown === -1 ? projects : projects.slice(0, firstUnknown);
      return known.map((project) => ({ kind: isArea(project.id as string, areas.index) ? 'area' : 'project' }));
    });
  }

  async listLabels(page: Page): Promise<{ found: JsonObject[]; next: string | null }> {
    return this.scanNames('label', [''], page, ['deleted_at'], async (labels) => labels.map(() => ({})));
  }

  private scanNames(entity: 'project' | 'label', scopes: string[], page: Page, absent: string[], more: (docs: JsonObject[]) => Promise<JsonObject[]>) {
    return this.scanScopes(
      scopes,
      page,
      byValue,
      (scope, room) => this.stubOf(scope || null).scan({ entity, over: 'name', absent, fields: entity === 'project' ? ['name', 'flow_mode'] : ['name'], ...room }) as Promise<Scanned<JsonObject, ScanPosition>>,
      async (_scope, docs) => (await more(docs)).map((extra, i) => (isSealedText(docs[i].name) ? [] : [{ id: docs[i].id, name: docs[i].name ?? '', ...extra }])),
    );
  }

  private async scanScopes<Row, At>(
    scopes: string[],
    page: Page,
    shape: CursorShape<At>,
    scan: (scope: string, room: { before?: At; examine: number; limit: number }) => Promise<Scanned<Row, At>>,
    view: (scope: string, rows: Row[], at: At[]) => Promise<JsonObject[][]>,
  ): Promise<{ found: JsonObject[]; next: string | null }> {
    const from: Place<At> = page.cursor === undefined ? { scope: '' } : decodeCursor(shape, page.cursor);
    const remaining = page.cursor === undefined ? scopes : scopes.filter((scope) => scope >= from.scope);
    const found: JsonObject[] = [];
    let examined = 0;
    for (const [index, scope] of remaining.entries()) {
      if (index === SCOPES_PER_REQUEST || found.length >= page.limit || examined >= EXAMINED_PER_REQUEST) return { found, next: encodeCursor(shape, scope, null) };
      const before = scope === from.scope ? from.before : undefined;
      const result = await scan(scope, { ...(before === undefined ? {} : { before }), examine: EXAMINED_PER_REQUEST - examined, limit: page.limit - found.length });
      examined += result.examined;
      const seen = await view(scope, result.found, result.at);
      found.push(...seen.flat());
      if (seen.length < result.found.length) return { found, next: encodeCursor(shape, scope, seen.length > 0 ? result.at[seen.length - 1] : (before ?? null)) };
      if (result.next) return { found, next: encodeCursor(shape, scope, result.next) };
    }
    return { found, next: null };
  }

  private async findTask(id: string): Promise<Stored | null> {
    if (!isId(id)) return null;
    const task = await this.coordinator.getEntity(this.ownerId, 'task', id);
    return task && !isGone(task.doc) && !isSealedTask(task.doc) ? task : null;
  }

  private async detail({ doc, projectId }: Stored): Promise<JsonObject> {
    const [area] = await (await this.areaReader()).areasOf(projectId ?? '', [{ task: doc as JsonObject }]);
    return taskDetail(doc, area);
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
    return { ok: true, value: { ...(await this.detail(task)), comments: comments as unknown as JsonObject[string] } };
  }

  async createTask(task: NewTask, idempotencyKey: string | null): Promise<Outcome<JsonObject>> {
    const request = await this.requestOf('task', idempotencyKey, task);
    const view = (made: Stored) => this.detail(made);
    const earlier = await this.madeEarlier('task', request, view);
    if (earlier) return earlier;

    if (task.project_id !== undefined) {
      const project = await this.coordinator.getEntity(this.ownerId, 'project', task.project_id);
      if (!project || isGone(project.doc) || project.doc.archived === true) return refuse(400, 'invalid_input', 'project_id: no such project');
    }
    const labels = await Promise.all(task.labels.map((label) => getUserSyncStub(this.ownerId).getEntity('label', label)));
    const missing = task.labels.find((_, i) => !labels[i] || isGone(labels[i]));
    if (missing !== undefined) return refuse(400, 'invalid_input', `labels: no label ${missing}`);
    const place = task.area_id === undefined ? null : await this.placeOf(task.area_id, task.project_id ?? null);
    if (place && !place.ok) return place;
    const now = Date.now();
    return this.create('task', request, { ...task, ...place?.fields, position: now, agent_name: this.agent.name }, now, view);
  }

  private async placeOf(areaId: string, projectId: string | null): Promise<{ ok: true; fields: Fields } | { ok: false; refusal: Refusal }> {
    const areas = await this.areaReader();
    await areas.loadProjects([areaId, projectId]);
    if (!isArea(areaId, areas.index)) return refuse(400, 'invalid_input', 'area_id: no such area');
    const ofProject = projectId === null ? null : areas.index.get(projectId);
    if (ofProject && ofProject !== areaId) return refuse(400, 'invalid_input', 'area_id: project_id is in another area');
    const inArea = withArea({}, areaId, areas.index);
    const { project_id, area_id } = projectId === null ? inArea : withProject(inArea, projectId, areas.index);
    return { ok: true, fields: { project_id, area_id: area_id ?? undefined } };
  }

  async addMemo(taskId: string, body: string, idempotencyKey: string | null): Promise<Outcome<JsonObject>> {
    const request = await this.requestOf('comment', idempotencyKey, { task_id: taskId, body });
    const earlier = await this.madeEarlier('comment', request, viewMemo);
    if (earlier) return earlier;

    const task = await this.findTask(taskId);
    if (!task) return TASK_NOT_FOUND;
    if (isDone(task.doc)) return refuse(409, 'task_completed', 'the task is completed');
    return this.create('comment', request, { task_id: taskId, author_id: this.ownerId, body, agent_name: this.agent.name }, Date.now(), viewMemo);
  }

  async markUrgent(id: string): Promise<Outcome<JsonObject>> {
    const task = await this.findTask(id);
    if (!task) return TASK_NOT_FOUND;
    if (isDone(task.doc)) return refuse(409, 'task_completed', 'the task is completed');
    if (task.doc.priority === 1) return { ok: true, value: await this.detail(task) };
    const ts = Date.now();
    const written = await this.coordinator.applyStrict(this.ownerId, [{ id: randomId('op'), entity: 'task', entityId: id, field: 'priority', value: 1, ts, device: this.device }], {
      fromAgent: true,
    });
    if (!written.ok) return this.refusedWrite(written);
    const after = await this.findTask(id);
    if (!after) return TASK_NOT_FOUND;
    if (after.doc.priority !== 1) return refuse(409, 'conflict', 'a later change to the priority won');
    return { ok: true, value: await this.detail(after) };
  }

  private async requestOf(entity: 'task' | 'comment', idempotencyKey: string | null, content: object): Promise<{ id: string; digest: string; isRepeatable: boolean }> {
    const id = idempotencyKey === null ? randomId(entity.slice(0, 3)) : await nameId(entity, `${this.agent.agentId}\0${idempotencyKey}`);
    return { id, digest: await sha256Hex(`${id}\0${JSON.stringify(content)}`), isRepeatable: idempotencyKey !== null };
  }

  private async madeEarlier(entity: 'task' | 'comment', request: { id: string; digest: string; isRepeatable: boolean }, view: (made: Stored) => Promise<JsonObject>): Promise<Outcome<JsonObject> | null> {
    if (!request.isRepeatable) return null;
    const found = await this.coordinator.getEntity(this.ownerId, entity, request.id);
    if (!found) return null;
    const first = await this.stubOf(found.projectId).creationOpId(entity, request.id, this.device);
    if (first !== request.digest) return refuse(409, 'idempotency_conflict', 'this Idempotency-Key was used for another request');
    if (isGone(found.doc)) return refuse(410, 'gone', 'what this Idempotency-Key made was deleted, and is not made again');
    return { ok: true, value: await view(found), isNew: false };
  }

  private async create(
    entity: 'task' | 'comment',
    request: { id: string; digest: string; isRepeatable: boolean },
    fields: Fields,
    now: number,
    view: (made: Stored) => Promise<JsonObject>,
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
    return { ok: true, value: await view(made ?? { doc: { id, ...fields, created_at: now }, projectId: null }), isNew: true };
  }

  private refusedWrite({ reason, detail }: { reason: string; detail?: string }) {
    if (reason === 'forbidden') return refuse(403, 'forbidden', 'the owner of the key cannot write here');
    if (reason === 'limit_ops_total') return refuse(409, reason, `agents may fill ${AGENT_SHARE_OF_OPS * 100}% of the changes this account can store, and that is full; the rest is kept for the person. The operator can raise limits.opsPerUser`);
    return refuse(400, reason, detail ?? reason);
  }
}
