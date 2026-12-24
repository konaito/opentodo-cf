import type { ScopedClock } from '../do/areaScan.ts';

export interface AreaProject {
  id: string;
  parent_id?: string | null;
  flow_mode?: string | null;
  archived?: boolean | null;
  deleted_at?: number | null;
  parent_clock?: ScopedClock;
}

export interface AreaFields {
  project_id?: string | null;
  area_id?: string | null;
}

export type AreaTask = AreaFields & { parent_id?: string | null; deleted_at?: number | null };

export interface Placement {
  project: string | null;
  area: string | null;
}

export type AreaIndex = ReadonlyMap<string, string | null>;

export const MAX_DEPTH = 64;

export const isLive = (project: AreaProject) => !project.deleted_at && !project.archived;

function isNewer(a: ScopedClock | undefined, b: ScopedClock | undefined): boolean {
  const [at, bt] = [a?.ts ?? 0, b?.ts ?? 0];
  return at === bt ? (a?.device ?? '') > (b?.device ?? '') : at > bt;
}

function topOfCircle(circle: AreaProject[]): string {
  return circle.reduce((top, project) => {
    const isLater = isNewer(project.parent_clock, top.parent_clock) || (!isNewer(top.parent_clock, project.parent_clock) && project.id > top.id);
    return isLater ? project : top;
  }).id;
}

const parentIn = (projects: ReadonlyMap<string, AreaProject>, { id, parent_id }: AreaProject) => (parent_id && parent_id !== id ? projects.get(parent_id) : undefined);

function topsOfCircles(projects: ReadonlyMap<string, AreaProject>): Set<string> {
  const settled = new Set<string>();
  const tops = new Set<string>();
  for (const start of projects.values()) {
    const path = new Map<string, AreaProject>();
    let at: AreaProject | undefined = start;
    while (at && !settled.has(at.id) && !path.has(at.id)) {
      path.set(at.id, at);
      at = parentIn(projects, at);
    }
    if (at && path.has(at.id)) {
      const chain = [...path.values()];
      tops.add(topOfCircle(chain.slice(chain.indexOf(at))));
    }
    for (const id of path.keys()) settled.add(id);
  }
  return tops;
}

export function areaIndex(projects: Iterable<AreaProject>): AreaIndex {
  const live = new Map([...projects].filter(isLive).map((project) => [project.id, project]));
  const tops = topsOfCircles(live);
  const areaOf = (project: AreaProject): string | null => {
    let at = project;
    for (let level = 1; level <= MAX_DEPTH; level++) {
      const parent = tops.has(at.id) ? undefined : parentIn(live, at);
      if (!parent) return at.flow_mode === 'area' ? at.id : null;
      at = parent;
    }
    return null;
  };
  return new Map([...live].map(([id, project]) => [id, areaOf(project)]));
}

export const isArea = (id: string | null | undefined, index: AreaIndex): id is string => !!id && index.get(id) === id;

export function placementOf(task: AreaFields, index: AreaIndex): Placement {
  const project = task.project_id ?? null;
  const above = project === null ? null : (index.get(project) ?? null);
  if (above) return { project: project === above ? null : project, area: above };
  return { project, area: isArea(task.area_id, index) ? task.area_id : null };
}

export function areaOfTask(task: AreaTask, index: AreaIndex, parentOf: (id: string) => AreaTask | undefined): string | null {
  let top = task;
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const above = top.project_id ? index.get(top.project_id) : null;
    if (above) return above;
    const parent = top.parent_id ? parentOf(top.parent_id) : undefined;
    if (!parent || parent.deleted_at) return placementOf(top, index).area;
    top = parent;
  }
  return null;
}

export const placementFields = ({ project, area }: Placement): { project_id: string | null; area_id: string | null } =>
  project ? { project_id: project, area_id: area } : { project_id: area, area_id: null };

export function withArea(task: AreaFields, area: string | null, index: AreaIndex) {
  const now = placementOf(task, index);
  const keepsProject = now.project !== null && !index.get(now.project);
  return placementFields({ project: keepsProject ? now.project : null, area });
}

export function withProject(task: AreaFields, project: string | null, index: AreaIndex) {
  if (project && index.get(project)) return { project_id: project, area_id: null };
  return placementFields({ project, area: placementOf(task, index).area });
}
