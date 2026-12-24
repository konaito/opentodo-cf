// A project row's menu in the sidebar and on the All projects page. In the sidebar it is
// the project header's whole menu (sidebar-project-menu, useProjectMenu), led by Share
// project, with Move up and Move down for the row in their place of every object menu
// (menus-one-order); on the All projects page it keeps the moves and the project's flow.
// The moves reorder the project among its siblings, which only its owner or an admin may do.
import { useState } from 'react'
import { moveProjectBy } from '../lib/move'
import type { Project } from '../lib/types'
import { t } from '../lib/i18n'
import { ActionMenu } from '../ui'
import { projectFlowItem } from './menus/flowMenu'
import { maintenanceItem } from './menus/reviewMenu'
import { useMethodMode } from '../lib/method/mode'
import { useMembership } from '../lib/localData'
import { canEditProject } from '../lib/sharing'
import { NamePrompt } from './NamePrompt'
import { renameProject } from './menus/projectAppearance'
import { useProjectMenu } from './menus/useProjectMenu'
import { useCurrentUserId } from '../lib/sharing'
import { moveItems, objectMenu } from './menus/objectMenu'

function rowMoves(project: Project, edges: { first: boolean; last: boolean } | undefined, movable: boolean, keys = false) {
  return moveItems(movable ? (d: -1 | 1) => moveProjectBy(project.id, d) : undefined, edges ?? { first: true, last: true }, { keys })
}

/** The sidebar's menu: the project header's, built only while it is open, with the row's moves. */
function SidebarProjectMenu({ project, edges, movable, onRename, className }: {
  project: Project; edges?: { first: boolean; last: boolean }; movable: boolean; onRename?: () => void; className: string
}) {
  const [open, setOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const userId = useCurrentUserId() ?? undefined
  const moves = rowMoves(project, edges, movable, true)
  const menu = useProjectMenu(project, { userId, rename: onRename ?? (() => setRenaming(true)), active: open, moves })
  return (
    <>
      <ActionMenu label={t('Menu for project {name}', { name: project.name })} title={project.name} groups={[{ items: [menu.shareItem] }, ...menu.groups]}
        width="sm:w-72" open={open} onOpenChange={setOpen}
        triggerClassName={`touch-target rounded-control px-1.5 py-0.5 text-faint hover:bg-sunken dark:hover:bg-raised ${className}`} />
      {menu.dialogs}
      {renaming && menu.editable &&
        <NamePrompt title={t('Rename project')} label={t('Project name')} initial={project.name}
          onSubmit={async (name) => { await renameProject(project, name); setRenaming(false) }} onCancel={() => setRenaming(false)} />}
    </>
  )
}

export function ProjectRowMenu({ project, edges, movable = false, appearance = false, onRename, className = '' }: {
  project: Project
  /** Its place among its siblings. */
  edges?: { first: boolean; last: boolean }
  /** Whether this user may reorder the project (project-sharing roles). */
  movable?: boolean
  /** The sidebar also offers project metadata editing. */
  appearance?: boolean
  /** Edits the name in the row; the name dialog without. */
  onRename?: () => void
  className?: string
}) {
  if (appearance) return <SidebarProjectMenu project={project} edges={edges} movable={movable} onRename={onRename} className={className} />
  return <PageProjectMenu project={project} edges={edges} movable={movable} className={className} />
}

/** The All projects page's menu: the moves, the flow and maintenance. */
function PageProjectMenu({ project, edges, movable, className }: {
  project: Project; edges?: { first: boolean; last: boolean }; movable: boolean; className: string
}) {
  const moves = rowMoves(project, edges, movable)
  // "Flow…" (project-flow-modes D7) for the owner and admins; under Simple lists only once a flow is set.
  const membership = useMembership(project.id)
  const mode = useMethodMode()
  const canEdit = membership !== undefined && canEditProject(membership?.role ?? 'owner')
  const flow = projectFlowItem(project, { mode, canEdit })
  // "Put in maintenance" / "End maintenance" (project-review-cadence D6), under the same rule.
  const maintenance = maintenanceItem(project, { mode, canEdit })
  const extra = [flow, maintenance].filter((i) => i !== null)
  const groups = objectMenu({ head: [], moves, groups: [{ items: extra }].filter((g) => g.items.length > 0) })
  if (groups.length === 0) return null
  return (
    <ActionMenu label={t('Menu for project {name}', { name: project.name })} title={project.name} groups={groups}
      triggerClassName={`touch-target rounded-control px-1.5 py-0.5 text-faint hover:bg-sunken dark:hover:bg-raised ${className}`} />
  )
}
