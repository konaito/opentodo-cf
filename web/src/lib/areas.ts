// Areas (OpenSpec change areas-sidebar, D1): the one place that says which projects are areas.
import { projectFlowOf } from './flow'
import { t } from './i18n'
import type { ProjectNode, ProjectTree } from './projects'

export type ProjectSide = 'project' | 'area'

/** An area is a project shown at the top level whose flow is Area; a sub-project with that flow is not one. */
export const isArea = (n: Pick<ProjectNode, 'parent' | 'item'>): boolean => n.parent === null && projectFlowOf(n.item) === 'area'

/** The side a project is listed on: that of the project at the top of its tree. */
export function sideOf(tree: ProjectTree, id: string): ProjectSide {
  let n = tree.nodes.get(id)
  while (n?.parent) n = tree.nodes.get(n.parent)
  return n && isArea(n) ? 'area' : 'project'
}

/** The top level of one side, in its order. */
export const rootsOn = (tree: ProjectTree, side: ProjectSide): ProjectNode[] => tree.roots.filter((n) => isArea(n) === (side === 'area'))

/** The whole top level as the app lists it: the projects, then the areas. */
export const rootsBySide = (tree: ProjectTree): ProjectNode[] => [...rootsOn(tree, 'project'), ...rootsOn(tree, 'area')]

/** What goes in Areas, while there is none (D4). */
export const areasHint = () => t('Ongoing work, such as accounting, contracts or sales.')
