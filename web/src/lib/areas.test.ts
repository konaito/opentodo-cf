// Areas (OpenSpec change areas-sidebar, D1 to D3): which projects are areas, which side of the
// sidebar a project is on, and moves that never touch the other side.
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { isArea, rootsOn, sideOf } from './areas'
import { db, useDatabase } from './db'
import { moveProjectBy, moveProjectTo } from './move'
import { applyOps, createProject, createTask, deleteProject, resetDeviceId, restoreProject, updateProject } from './ops'
import { compareByPosition } from './ordering'
import { buildProjectTree, siblingEdges } from './projects'
import type { Op, Project } from './types'
import { sortProjectsUndoable } from './undoActions'

let n = 0
beforeEach(() => {
  useDatabase(`areas-${Date.now()}-${n++}`)
  resetDeviceId()
})

const row = (id: string, fields: Partial<Project> = {}): Project =>
  ({ id, name: id, color: '', position: 1, archived: false, parent_id: null, created_at: 1, deleted_at: null, _clock: {}, ...fields }) as Project
const seed = (id: string, fields: Record<string, unknown>): Op[] =>
  Object.entries({ name: id, created_at: 1, ...fields }).map(([field, value]) => ({ id: crypto.randomUUID(), entity: 'project', entityId: id, field, value, ts: 1, device: 'seed' }))

describe('which projects are areas', () => {
  const tree = buildProjectTree([
    row('site', { position: 1 }),
    row('upkeep', { parent_id: 'site', flow_mode: 'area' }),
    row('finance', { position: 2, flow_mode: 'area' }),
    row('invoices', { parent_id: 'finance' }),
    row('paid', { parent_id: 'invoices' }),
    row('steps', { position: 3, flow_mode: 'sequential' }),
    row('closed', { position: 4, archived: true }),
    row('lifted', { position: 5, parent_id: 'closed', flow_mode: 'area' }),
  ])
  const at = (id: string) => tree.nodes.get(id)!

  it('a top-level project whose flow is Area is one; a sub-project with that flow is not', () => {
    expect(['site', 'upkeep', 'finance', 'invoices', 'steps'].filter((id) => isArea(at(id)))).toEqual(['finance'])
  })

  it('a project shown at the top level because its parent is archived counts by its own flow', () => {
    expect(isArea(at('lifted'))).toBe(true)
  })

  it('a sub-project is on the side of the project at its top', () => {
    expect(Object.fromEntries([...tree.nodes.keys()].map((id) => [id, sideOf(tree, id)]))).toEqual({
      site: 'project', upkeep: 'project', finance: 'area', invoices: 'area', paid: 'area', steps: 'project', lifted: 'area',
    })
    expect(sideOf(tree, 'gone')).toBe('project')
  })

  it('splits the top level without changing the order', () => {
    expect(rootsOn(tree, 'project').map((x) => x.id)).toEqual(['site', 'steps'])
    expect(rootsOn(tree, 'area').map((x) => x.id)).toEqual(['finance', 'lifted'])
  })

  it('Move up and Move down look at the same side only', () => {
    expect(siblingEdges(tree, at('steps'))).toEqual({ first: false, last: true })
    expect(siblingEdges(tree, at('finance'))).toEqual({ first: true, last: false })
    expect(siblingEdges(tree, at('invoices'))).toEqual({ first: true, last: true })
  })
})

describe('moves stay on one side', () => {
  const AREAS = ['contracts', 'finance', 'sales']
  const PROJECTS = ['crm', 'app', 'bot']
  beforeEach(async () => {
    // Interleaved, so a move that looked at the whole top level would step over the other side.
    await applyOps([
      ...seed('crm', { position: 1000 }), ...seed('contracts', { position: 1001, flow_mode: 'area' }),
      ...seed('app', { position: 1002 }), ...seed('finance', { position: 1003, flow_mode: 'area' }),
      ...seed('bot', { position: 1004 }), ...seed('sales', { position: 1005, flow_mode: 'area' }),
      ...seed('invoices', { position: 1, parent_id: 'finance' }),
    ])
  })
  const positions = async (ids: string[]) => (await db.projects.bulkGet(ids)).map((p) => p!.position)
  const order = async (ids: string[]) => (await db.projects.bulkGet(ids)).map((p) => p!).sort(compareByPosition).map((p) => p.id)

  it('a step up goes past the project before it, not past an area', async () => {
    const before = await positions(AREAS)
    expect(await moveProjectBy('bot', -1)).toBe(true)
    expect(await order(PROJECTS)).toEqual(['crm', 'bot', 'app'])
    expect(await positions(AREAS)).toEqual(before)
  })

  it('areas step, go to an end and are dropped without moving a project', async () => {
    const before = await positions(PROJECTS)
    expect(await moveProjectBy('contracts', -1)).toBe(false)
    await moveProjectBy('sales', 'top')
    expect(await order(AREAS)).toEqual(['sales', 'contracts', 'finance'])
    expect(await moveProjectTo('sales', { parent_id: null, at: { after: 'finance' } })).toBe(true)
    expect(await order(AREAS)).toEqual(['contracts', 'finance', 'sales'])
    for (let i = 0; i < 30; i++) await moveProjectBy('sales', i % 2 ? 1 : -1)
    expect(await positions(PROJECTS)).toEqual(before)
  })

  it('refuses a drop beside a project of the other side', async () => {
    expect(await moveProjectTo('app', { parent_id: null, at: { before: 'finance' } })).toBe(false)
    expect(await moveProjectTo('finance', { parent_id: null, at: { after: 'crm' } })).toBe(false)
    expect(await moveProjectTo('invoices', { parent_id: null, at: { before: 'sales' } })).toBe(false)
    expect((await db.projects.get('invoices'))!.parent_id).toBe('finance')
  })

  it('Sort by name sorts the projects and leaves the areas', async () => {
    const before = await positions(AREAS)
    await sortProjectsUndoable(null, 'en')
    expect(await order(PROJECTS)).toEqual(['app', 'bot', 'crm'])
    expect(await positions(AREAS)).toEqual(before)
  })
})

describe('an area is a project with the Area flow', () => {
  it('is written whole in one batch, last on its side', async () => {
    const id = await createProject({ name: ' Finance ', flow_mode: 'area' })
    expect(await db.projects.get(id)).toMatchObject({ name: 'Finance', flow_mode: 'area', parent_id: null })
    expect(new Set((await db.outbox.toArray()).map((o) => o.ts)).size).toBe(1)
  })

  it('changes sides with its flow, and back', async () => {
    const id = await createProject({ name: 'Finance' })
    const side = async () => sideOf(buildProjectTree(await db.projects.toArray()), id)
    expect(await side()).toBe('project')
    await updateProject(id, { flow_mode: 'area' })
    expect(await side()).toBe('area')
    await updateProject(id, { flow_mode: 'parallel' })
    expect(await side()).toBe('project')
  })

  it('goes to the Trash with its tasks and comes back with them', async () => {
    const id = await createProject({ name: 'Finance', flow_mode: 'area' })
    const task = await createTask({ title: 'Send the invoice', project_id: id })
    await deleteProject(id)
    expect((await db.projects.get(id))!.deleted_at).not.toBeNull()
    expect(rootsOn(buildProjectTree(await db.projects.toArray()), 'area')).toEqual([])
    expect((await db.tasks.get(task))!.project_id).toBe(id)
    await restoreProject(id)
    expect(rootsOn(buildProjectTree(await db.projects.toArray()), 'area').map((x) => x.id)).toEqual([id])
    expect((await db.tasks.get(task))).toMatchObject({ project_id: id, deleted_at: null })
  })
})
