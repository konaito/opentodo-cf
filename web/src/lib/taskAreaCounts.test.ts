import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { completedBySection, tasksForView, withCompletedInPlace, type ListScope } from './listGroups'
import { summarizeProjects } from './projectHealth'
import { buildProjectTree, rollUpCounts } from './projects'
import { countLookups, patchSidebarCounts, sidebarCounts } from './sidebarCounts'
import { areaIndex, otherPlace, parentsIn } from './taskArea'
import type { Project, Task } from './types'

const TODAY = '2026-12-24'
const project = (id: string, over: Partial<Project> = {}) => ({ id, name: id, color: '', position: 1, archived: false, parent_id: null, created_at: 1, deleted_at: null, _clock: {}, ...over }) as Project
const projects = [
  project('website'), project('launch'), project('sales', { flow_mode: 'area' }), project('leads', { parent_id: 'sales' }), project('finance', { flow_mode: 'area' }),
  project('closed', { archived: true }),
]
const task = (id: string, over: Partial<Task> = {}) => ({
  id, title: id, description: '', project_id: null, section_id: null, parent_id: null, position: 1, priority: 4, due: null, deadline: null, start: null, labels: [], completed_at: null, deleted_at: null,
  created_at: 1, assignee_id: null, _clock: {}, ...over,
}) as unknown as Task
const tasks = [
  task('a-both', { project_id: 'website', area_id: 'sales' }),
  task('b-both-sub', { project_id: 'website', parent_id: 'a-both' }),
  task('c-only', { project_id: 'sales' }),
  task('d-below', { project_id: 'leads' }),
  task('e-project', { project_id: 'website' }),
  task('f-done', { project_id: 'launch', area_id: 'sales', completed_at: 5 }),
  task('g-closed', { project_id: 'closed', area_id: 'sales' }),
  task('h-stale', { project_id: 'launch', area_id: 'launch' }),
]
const areas = areaIndex(projects)
const count = (list: Task[], index = areas) => Object.fromEntries(sidebarCounts(list, TODAY, 'me', countLookups(list, new Set(['closed']), index)).own)
const scope = (id: string): ListScope => ({ view: 'project', id, areas })
const ids = (list: readonly Task[]) => list.map((x) => x.id)

describe('an area lists and counts the tasks linked to it', () => {
  it('beside its own, once each, their subtasks with them', () => {
    expect(ids(tasksForView(scope('sales'), tasks, projects, TODAY))).toEqual(['a-both', 'b-both-sub', 'c-only'])
    expect(ids(tasksForView(scope('website'), tasks, projects, TODAY))).toEqual(['a-both', 'b-both-sub', 'e-project'])
    expect(count(tasks)).toEqual({ website: 2, launch: 1, sales: 2, leads: 1 })
  })

  it('a folded area adds the projects below it, and no task twice', () => {
    const own = new Map(Object.entries(count(tasks)))
    expect(rollUpCounts(own, buildProjectTree(projects), new Set(['sales'])).get('sales')).toBe(3)
  })

  it('the phone row and the All projects table count the same', () => {
    const summary = summarizeProjects({ projects, tasks, today: TODAY, now: 1 })
    expect(summary.get('sales')).toMatchObject({ open: 4, done: 1 })
    expect(summary.get('website')!.open).toBe(3)
    expect(summary.get('launch')).toMatchObject({ open: 1, done: 1 })
  })

  it('its completed tasks too', () => {
    expect([...completedBySection(tasks, 'sales', new Map(), areas).values()].map(ids)).toEqual([['f-done']])
    expect(ids(withCompletedInPlace([], tasks, 'sales', null, areas))).toEqual(['f-done'])
  })

  it('a subtask of a completed parent stays and becomes a row of its own', () => {
    const done = tasks.map((x) => (x.id === 'a-both' ? { ...x, completed_at: 9 } : x))
    expect(ids(tasksForView(scope('sales'), done, projects, TODAY))).toEqual(['b-both-sub', 'c-only'])
    expect(count(done).sales).toBe(2)
  })
})

describe('what changes the counts', () => {
  const after = (id: string, over: Partial<Task>) => tasks.map((x) => (x.id === id ? { ...x, ...over } : x))
  it.each<[string, string, Partial<Task>, number]>([
    ['another area', 'a-both', { area_id: 'finance' }, 1],
    ['no area', 'a-both', { area_id: null }, 1],
    ['a new link', 'e-project', { area_id: 'sales' }, 3],
    ['a move to the area', 'a-both', { project_id: 'sales', area_id: null }, 2],
    ['a completion', 'c-only', { completed_at: 1 }, 1],
    ['a subtask on its own', 'b-both-sub', { parent_id: null }, 2],
  ])('%s: patched as counted again', (_name, id, over, sales) => {
    const next = after(id, over)
    const full = sidebarCounts(next, TODAY, 'me', countLookups(next, new Set(['closed']), areas))
    const prev = sidebarCounts(tasks, TODAY, 'me', countLookups(tasks, new Set(['closed']), areas))
    const change = { id, before: tasks.find((x) => x.id === id), after: next.find((x) => x.id === id) }
    const patched = patchSidebarCounts(prev, [change], next, TODAY, 'me', countLookups(next, new Set(['closed']), areas))
    expect(Object.fromEntries((patched ?? full).own)).toEqual(Object.fromEntries(full.own))
    if (id !== 'a-both') expect(patched).not.toBeNull()
    expect(full.own.get('sales')).toBe(sales)
  })

  it.each<[string, Partial<Project>]>([['deleted', { deleted_at: 1 }], ['archived', { archived: true }], ['given another flow', { flow_mode: 'parallel' }], ['put under a project', { parent_id: 'website' }]])('an area that is %s holds no linked task', (_name, over) => {
    const index = areaIndex(projects.map((p) => (p.id === 'sales' ? { ...p, ...over } : p)))
    expect(count(tasks, index).sales).toBe(1)
    expect(count(tasks, index).website).toBe(2)
    expect(count(tasks, areas).sales).toBe(2)
  })
})

it('a row names the place that is not on screen', () => {
  const other = (id: string, page: string) => otherPlace(tasks.find((x) => x.id === id)!, page, areas, parentsIn(tasks))
  expect([other('a-both', 'sales'), other('a-both', 'website'), other('c-only', 'sales'), other('e-project', 'website'), other('h-stale', 'launch')]).toEqual(['website', 'sales', null, null, null])
})
