// Which area a task belongs to (OpenSpec change task-areas, D2 and D3): the one place that reads
// and writes the pair project_id and area_id. The worker's agent routes keep the same rules;
// both read web/src/lib/taskArea.vectors.json.
import { projectFlowOf } from './flow'
import { buildTree } from './tree'
import type { Project, Task } from './types'

export type AreaProject = Pick<Project, 'id' | 'parent_id' | 'flow_mode' | 'archived' | 'deleted_at'> & Partial<Pick<Project, 'position' | '_clock'>>
export type AreaFields = Pick<Task, 'project_id' | 'area_id'>
export type AreaTask = AreaFields & { parent_id?: string | null; deleted_at?: number | null }
export type AreaParentOf = (id: string) => AreaTask | undefined
/** What a task's two fields say: the project (a project below an area included) and the area. */
export interface Placement { project: string | null; area: string | null }

const MAX_DEPTH = 64

/** The area each live project is in: its own id for an area, that of the area above it, or null on the projects' side. */
export type AreaIndex = ReadonlyMap<string, string | null>

export function areaIndex(projects: Iterable<AreaProject>): AreaIndex {
  const { roots } = buildTree([...projects].filter((p) => !p.deleted_at && !p.archived))
  const out = new Map<string, string | null>()
  for (const root of roots) {
    const area = projectFlowOf(root.item) === 'area' ? root.id : null
    const nodes = [root]
    for (let n = nodes.pop(); n; n = nodes.pop()) {
      out.set(n.id, area)
      nodes.push(...n.children)
    }
  }
  return out
}

export const NO_AREAS: AreaIndex = new Map()

/** The rows of a list by id, indexed on the first lookup. */
export function parentsIn<T extends AreaTask & { id: string }>(tasks: readonly T[]): (id: string) => T | undefined {
  let byId: Map<string, T> | undefined
  return (id) => (byId ??= new Map(tasks.map((task) => [task.id, task]))).get(id)
}

const isAreaId = (id: string | null | undefined, index: AreaIndex): id is string => !!id && index.get(id) === id

/** A top-level task's place. */
export function placementOf(task: AreaFields, index: AreaIndex): Placement {
  const project = task.project_id ?? null
  const above = project === null ? null : index.get(project) ?? null
  if (above) return { project: project === above ? null : project, area: above }
  return { project, area: isAreaId(task.area_id, index) ? task.area_id : null }
}

/** The area a task is in, or null; a subtask is in its parent's, completed or not, and a parent in the Trash is not there. */
export function areaOfTask(task: AreaTask, index: AreaIndex, parentOf: AreaParentOf): string | null {
  let top = task
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const above = top.project_id ? index.get(top.project_id) : null
    if (above) return above
    const parent = top.parent_id ? parentOf(top.parent_id) : undefined
    if (!parent || parent.deleted_at) return placementOf(top, index).area
    top = parent
  }
  return null
}

/**
 * The area a task of a project is linked to through `area_id`, its parent's for a subtask; null for
 * a task whose own project is an area or below one, which that project's list shows already.
 */
export function linkedArea(task: AreaTask, index: AreaIndex, parentOf: AreaParentOf): string | null {
  return task.project_id && index.get(task.project_id) ? null : areaOfTask(task, index, parentOf)
}

export type TaskFilter = (task: AreaTask) => boolean

/**
 * Whether a task is in a project's own list: its own tasks and, when the project is an area, the
 * tasks of other projects linked to it, archived projects' left out.
 */
export function inListOf(projectId: string, index: AreaIndex, parentOf: AreaParentOf): TaskFilter {
  if (index.get(projectId) !== projectId) return (task) => task.project_id === projectId
  return (task) => task.project_id === projectId || ((!task.project_id || index.has(task.project_id)) && linkedArea(task, index, parentOf) === projectId)
}

/** How many tasks, subtasks counted with their parent, leave the area they are linked to when the projects change from `before` to `after`. */
export function leavingAreas(tasks: readonly (AreaTask & { id: string })[], before: AreaIndex, after: AreaIndex): number {
  const parentOf = parentsIn(tasks)
  const leaves = (task: AreaTask) => {
    const area = linkedArea(task, before, parentOf)
    return area !== null && areaOfTask(task, after, parentOf) !== area
  }
  return tasks.filter((task) => {
    const parent = task.parent_id ? parentOf(task.parent_id) : undefined
    return !task.deleted_at && leaves(task) && !(parent && !parent.deleted_at && leaves(parent))
  }).length
}

/** Where else a row of a project's list is: the project of a task linked to the area on screen, the area of a project's task. */
export function otherPlace(task: AreaTask, page: string, index: AreaIndex, parentOf: AreaParentOf): string | null {
  const area = linkedArea(task, index, parentOf)
  return area === page ? task.project_id : area
}

/** The two fields of a place: a task that is only in an area holds it in project_id. */
export function placementFields({ project, area }: Placement): { project_id: string | null; area_id: string | null } {
  return project ? { project_id: project, area_id: area } : { project_id: area, area_id: null }
}

/** Choosing an area, or none: a task of a project stays in it; one below an area leaves that area's projects. */
export function withArea(task: AreaFields, area: string | null, index: AreaIndex) {
  const now = placementOf(task, index)
  const keeps = now.project !== null && !index.get(now.project)
  return placementFields({ project: keeps ? now.project : null, area })
}

/** Choosing a project, or none: the task stays in its area, unless the project is an area or below another one. */
export function withProject(task: AreaFields, project: string | null, index: AreaIndex) {
  if (project && index.get(project)) return { project_id: project, area_id: null }
  return placementFields({ project, area: placementOf(task, index).area })
}

/** What moving a task to `project`, or out of every project, writes to `area_id`: it stays in its area while it goes to a project outside them. */
export function movedArea(task: AreaTask, project: string | null, index: AreaIndex, parentOf: AreaParentOf): { area_id?: string | null } {
  if (!project || index.get(project)) return areaPatch(task, null)
  return keptArea(task, areaOfTask(task, index, parentOf), index, parentOf)
}

/** What a new parent writes to `area_id`: a task made a top-level one keeps the area it had, a subtask holds none. */
export function reparentedArea(task: AreaTask, parent: string | null, index: AreaIndex, parentOf: AreaParentOf): { area_id?: string | null } {
  return parent === null ? keptArea(task, linkedArea(task, index, parentOf), index, parentOf) : areaPatch(task, null)
}

const areaPatch = (task: AreaFields, area: string | null) => ((task.area_id ?? null) === area ? {} : { area_id: area })

/** A top-level task's own link that is not read now (its area is archived, say) stays stored. */
function keptArea(task: AreaTask, area: string | null, index: AreaIndex, parentOf: AreaParentOf) {
  const parent = task.parent_id ? parentOf(task.parent_id) : undefined
  const own = (!parent || !!parent.deleted_at) && !(task.project_id && index.get(task.project_id))
  return area === null && own ? {} : areaPatch(task, area)
}
