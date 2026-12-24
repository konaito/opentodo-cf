// @vitest-environment happy-dom
// A task in a project and in an area, on both pages (OpenSpec change task-areas,
// project-organization "An area lists its tasks and those linked to it").
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../lib/db'
import { createProject, createTask, resetDeviceId, updateTask } from '../lib/ops'
import { dropUndoable } from '../lib/undoActions'
import { START_VIEW_KEY } from '../lib/views'
import type { User } from '../lib/types'
import { minWidthPx, render, waitFor } from '../ui/test-utils'
import { resetPanel } from './panel'
import { navigate } from './router'
import { Shell } from './Shell'
import { TaskListView } from './TaskListView'
import { resetTaskTrail } from './taskTrail'

const user = { id: 'u1', email: 'a@example.com', name: 'Ada', role: 'owner', created_at: 0 } as unknown as User
const original = window.matchMedia
beforeEach(async () => {
  await db.delete()
  await db.open()
  resetDeviceId()
  await db.meta.put({ key: START_VIEW_KEY, value: 'inbox' })
  localStorage.clear()
  resetPanel()
  resetTaskTrail()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
})
afterEach(() => { window.matchMedia = original; vi.unstubAllGlobals() })

const row = (id: string) => document.querySelector<HTMLElement>(`[data-task-id="${id}"]`)
const place = async (id: string) => {
  const task = await db.tasks.get(id)
  return { project: task!.project_id ?? null, area: task!.area_id ?? null, parent: task!.parent_id ?? null }
}

async function seed() {
  const site = await createProject({ name: 'Website' })
  const sales = await createProject({ name: 'Sales', flow_mode: 'area' })
  const only = await createTask({ title: 'Call back', project_id: sales })
  const both = await createTask({ title: 'Send the quote', project_id: site })
  await updateTask(both, { area_id: sales })
  const plain = await createTask({ title: 'New header', project_id: site })
  return { site, sales, only, both, plain }
}

describe('the two pages', () => {
  it('the area lists both kinds in one list and names the project; the project names the area', async () => {
    const s = await seed()
    let r = await render(<TaskListView route={{ view: 'project', id: s.sales }} />)
    await waitFor(() => !!row(s.both) && !!row(s.only), 'both tasks')
    expect(row(s.plain)).toBeNull()
    expect(row(s.both)!.querySelector('[data-project]')?.textContent).toBe('Website')
    expect(row(s.only)!.querySelector('[data-project]')).toBeNull()
    await r.unmount()
    r = await render(<TaskListView route={{ view: 'project', id: s.site }} />)
    await waitFor(() => !!row(s.both) && !!row(s.plain), 'the project')
    expect(row(s.both)!.querySelector('[data-project]')?.textContent).toBe('Sales')
    expect(row(s.plain)!.querySelector('[data-project]')).toBeNull()
    await updateTask(s.both, { title: 'Send the new quote' })
    await waitFor(() => !!row(s.both)?.textContent?.includes('Send the new quote'), 'the same task')
    await r.unmount()
  })

  it('on a phone too', async () => {
    window.matchMedia = ((q: string) => ({
      matches: q.includes('min-width') ? minWidthPx(q) <= 390 : false, media: q, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    })) as typeof window.matchMedia
    const s = await seed()
    navigate({ view: 'project', id: s.sales })
    const r = await render(<Shell user={user} onLogout={() => {}} />)
    await waitFor(() => !!row(s.both) && !!row(s.only), 'both tasks')
    expect(row(s.both)!.querySelector('[data-fact="project"]')?.textContent).toBe('Website')
    expect(row(s.only)!.querySelector('[data-fact="project"]')).toBeNull()
    await r.unmount()
  })
})

describe('a drop on an area', () => {
  it('a project’s task stays in its project; a task of no project moves in', async () => {
    const s = await seed()
    const loose = await createTask({ title: 'Loose' })
    await dropUndoable(`project:${s.sales}`, [s.plain, loose])
    expect(await place(s.plain)).toEqual({ project: s.site, area: s.sales, parent: null })
    expect(await place(loose)).toEqual({ project: s.sales, area: null, parent: null })
  })

  it('a subtask leaves its parent; a task in another area moves', async () => {
    const s = await seed()
    const legal = await createProject({ name: 'Legal', flow_mode: 'area' })
    const sub = await createTask({ title: 'Icons', project_id: s.site, parent_id: s.plain })
    await dropUndoable(`project:${legal}`, [sub, s.only, s.both])
    expect(await place(sub)).toEqual({ project: s.site, area: legal, parent: null })
    expect(await place(s.only)).toEqual({ project: legal, area: null, parent: null })
    expect(await place(s.both)).toEqual({ project: s.site, area: legal, parent: null })
  })
})
