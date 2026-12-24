import { type Looked, MAX_CLIMB } from '../do/areaScan.ts';
import type { JsonObject } from '../types.ts';
import type { getUserSyncStub, getProjectScopeStub } from '../sync/coordinator.ts';
import { type AreaIndex, areaIndex, areaOfTask, type AreaProject, type AreaTask, isLive } from './taskArea.ts';

type Ask = (ids: string[], max: number) => Promise<Looked[]>;
type Id = string | null | undefined;

const PROJECT_FIELDS = ['flow_mode', 'archived', 'deleted_at'];
const TASK_FIELDS = ['project_id', 'area_id', 'deleted_at'];
const isGone = (doc: JsonObject) => !isLive(doc as unknown as AreaProject);

class Lineage {
  readonly rows = new Map<string, Looked>();

  constructor(private room: number) {}

  private firstUnknown(id: Id): string | null {
    const passed = new Set<string>();
    let at = id;
    while (at && !passed.has(at) && passed.size < MAX_CLIMB) {
      passed.add(at);
      const row = this.rows.get(at);
      if (!row) return at;
      if (!row.doc || isGone(row.doc)) return null;
      at = row.doc.parent_id as Id;
    }
    return null;
  }

  isKnown(id: Id): boolean {
    return this.firstUnknown(id) === null;
  }

  async load(ids: Iterable<Id>, ask: Ask, isBounded: boolean): Promise<void> {
    const wanted = [...new Set(ids)];
    for (;;) {
      const unknown = [...new Set(wanted.map((id) => this.firstUnknown(id)).filter((id) => id !== null))];
      const max = isBounded ? this.room : Number.MAX_SAFE_INTEGER;
      if (unknown.length === 0 || max <= 0) return;
      const looked = await ask(unknown.slice(0, max), max);
      if (looked.length === 0) throw new Error('a lookup answered nothing');
      for (const row of looked) this.rows.set(row.id, row);
      this.room -= looked.length;
    }
  }
}

export interface PlacedTask {
  task: JsonObject;
  above?: JsonObject[];
}

export class AreaReader {
  private readonly parents: Lineage;
  private readonly projects: Lineage;
  private hasPlaced = false;
  private known: { size: number; index: AreaIndex } = { size: 0, index: new Map() };

  constructor(
    private readonly personal: ReturnType<typeof getUserSyncStub>,
    private readonly sharedStub: typeof getProjectScopeStub,
    private readonly shared: ReadonlySet<string>,
    rooms: { parents: number; projects: number },
  ) {
    this.parents = new Lineage(rooms.parents);
    this.projects = new Lineage(rooms.projects);
  }

  get index(): AreaIndex {
    const { rows } = this.projects;
    if (rows.size !== this.known.size) {
      const projects = [...rows.values()].flatMap(({ doc, clock }) => (doc ? [{ ...doc, parent_clock: clock } as unknown as AreaProject] : []));
      this.known = { size: rows.size, index: areaIndex(projects) };
    }
    return this.known.index;
  }

  private readonly askProjects: Ask = async (ids, max) => {
    const own = ids.filter((id) => !this.shared.has(id));
    const [personal, ...ofShared] = await Promise.all([
      own.length > 0 ? (this.personal.withParents('project', own, PROJECT_FIELDS, max) as Promise<Looked[]>) : [],
      ...ids.filter((id) => this.shared.has(id)).map((id) => this.sharedStub(id).withParents('project', [id], PROJECT_FIELDS, 1) as Promise<Looked[]>),
    ]);
    return [...personal.filter(({ id }) => !this.shared.has(id)), ...ofShared.flat()];
  };

  levelsBetween(id: string, area: string): number {
    let levels = 0;
    for (let at: Id = id; at && at !== area && levels < MAX_CLIMB; levels++) at = this.projects.rows.get(at)?.doc?.parent_id as Id;
    return levels;
  }

  loadProjects(ids: Id[], isBounded = false): Promise<void> {
    return this.projects.load(ids, this.askProjects, isBounded);
  }

  knowsProject(id: Id): boolean {
    return this.projects.isKnown(id);
  }

  async areasOf(scope: string, tasks: PlacedTask[]): Promise<Array<string | null>> {
    const areas = await this.place(scope, tasks, true);
    if (areas.length === 0 && tasks.length > 0 && !this.hasPlaced) areas.push(...(await this.place(scope, tasks.slice(0, 1), false)));
    this.hasPlaced ||= areas.length > 0;
    return areas;
  }

  private async place(scope: string, tasks: PlacedTask[], isBounded: boolean): Promise<Array<string | null>> {
    const stub = scope ? this.sharedStub(scope) : this.personal;
    const climbing = tasks.filter(({ above }) => !above).map(({ task }) => task.parent_id as Id);
    await this.parents.load(climbing, (ids, max) => stub.withParents('task', ids, TASK_FIELDS, max) as Promise<Looked[]>, isBounded);
    const chains = tasks.map(({ task, above }) => [task, ...(above ?? this.chainAbove(task))]);
    await this.loadProjects(chains.flatMap((chain) => chain.flatMap(({ project_id, area_id }) => [project_id as Id, area_id as Id])), isBounded);

    const areas: Array<string | null> = [];
    for (const [i, { task, above }] of tasks.entries()) {
      const isSettled = (above || this.parents.isKnown(task.parent_id as Id)) && chains[i].every((node) => this.knowsProject(node.project_id as Id) && this.knowsProject(node.area_id as Id));
      if (!isSettled) break;
      const byId = new Map(chains[i].map((node) => [node.id as string, node as unknown as AreaTask]));
      areas.push(areaOfTask(task as unknown as AreaTask, this.index, (id) => byId.get(id)));
    }
    return areas;
  }

  private chainAbove(task: JsonObject): JsonObject[] {
    const chain = new Map<string, JsonObject>([[task.id as string, task]]);
    let at = task.parent_id as Id;
    while (at && !chain.has(at)) {
      const doc = this.parents.rows.get(at)?.doc;
      if (!doc || isGone(doc)) break;
      chain.set(at, doc);
      at = doc.parent_id as Id;
    }
    return [...chain.values()].slice(1);
  }
}
