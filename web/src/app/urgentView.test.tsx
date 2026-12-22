// @vitest-environment happy-dom
// Urgent (OpenSpec change urgent-view): every open P1 task in one list, with a red count in the sidebar.
import 'fake-indexeddb/auto'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, useDatabase } from '../lib/db'
import { applyOps, createProject, createTask, resetDeviceId, updateProject, updateTask } from '../lib/ops'
import type { Op, User } from '../lib/types'
import { getStartView, setStartView, resolveStartView } from '../lib/views'
import { listOf } from '../lib/lastList'
import { keysOf } from '../lib/shortcuts'
import { click, key, minWidthPx, render, type, waitFor } from '../ui/test-utils'
import { taskDefaults } from './listActions'
import CommandPalette from './palette/CommandPalette'
import { addFromBar } from './palette/addFromBar'
import { resetPanel } from './panel'
import { withListDefaults } from './QuickAddSheet'
import { VIEW_QUICK_ADD, navigate, parseRoute, routePath } from './router'
import { Shell } from './Shell'
import { Sidebar } from './Sidebar'
import { TaskListView } from './TaskListView'

const user = { id: 'me', email: 'a@example.com', name: 'Ada', role: 'owner', created_at: 0 } as unknown as User
const original = window.matchMedia
let n = 0

beforeEach(() => {
  useDatabase(`urgent-${Date.now()}-${n++}`)
  resetDeviceId()
  resetPanel()
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
})
afterEach(() => { window.matchMedia = original; vi.unstubAllGlobals(); navigate({ view: 'inbox' }) })

const rowTitles = (root: ParentNode) => [...root.querySelectorAll('[data-task-id] [data-row-title]')].map((e) => e.textContent)
const row = (root: ParentNode) => root.querySelector<HTMLElement>('nav[data-sidebar-primary] [data-destination="urgent"]')!
const badge = (root: ParentNode) => row(root)?.querySelector('[data-count-tone="danger"]')?.getAttribute('data-open-count') ?? null
const remote = (id: string, entityId: string, field: string, value: unknown): Op => ({ id, entity: 'task', entityId, field, value, ts: Date.now() + 60_000, device: 'laptop' }) as Op

describe('the Urgent list', () => {
  it('lists P1 tasks of every project by project, and a task leaves when it is completed or loses P1', async () => {
    const a = await createProject({ name: 'Alpha' })
    const b = await createProject({ name: 'Beta' })
    const undated = await createTask({ title: 'No date', priority: 1, project_id: a })
    const late = await createTask({ title: 'Late', priority: 1, project_id: b, due: { date: '2020-01-01' } })
    await createTask({ title: 'Ordinary', project_id: a })
    const r = await render(<TaskListView route={{ view: 'urgent' }} userId="me" />)
    await waitFor(() => rowTitles(r.container).length === 2, 'two urgent tasks')
    expect(rowTitles(r.container)).toEqual(['No date', 'Late'])
    expect(r.container.querySelector('[data-page-title]')?.textContent).toBe('Urgent')
    await act(async () => { await updateTask(undated, { priority: 2 }) })
    await waitFor(() => rowTitles(r.container).join() === 'Late', 'the P2 task left')
    await act(async () => { await applyOps([remote('x1', late, 'completed_at', Date.now())]) })
    await waitFor(() => !!r.container.querySelector('[data-empty-state="urgent"]'), 'empty once the last is done elsewhere')
    await r.unmount()
  })

  it('a task added there is P1, unless the line says another priority', async () => {
    expect(taskDefaults({ view: 'urgent' }, '2026-10-14')).toMatchObject({ priority: 1, project_id: null, due: null })
    expect(taskDefaults({ view: 'inbox' }, '2026-10-14')).not.toHaveProperty('priority')
    const r = await render(<TaskListView route={{ view: 'urgent' }} userId="me" />)
    await waitFor(() => !!r.container.querySelector('[data-quick-add-row] [role=combobox]'), 'the quick add')
    const field = r.container.querySelector<HTMLTextAreaElement>('[data-quick-add-row] [role=combobox]')!
    await type(field, 'Call the bank')
    await key(field, 'Enter')
    await waitFor(() => rowTitles(r.container).join() === 'Call the bank', 'the new task in the list')
    expect((await db.tasks.toArray()).map((t) => t.priority)).toEqual([1])
    await r.unmount()
  })
})

describe('the Urgent destination', () => {
  it('shows a red count of the same tasks, in its name too, and no badge at zero; another device changes it', async () => {
    const r = await render(<Sidebar route={{ view: 'inbox' }} user={user} />)
    await waitFor(() => !!row(r.container), 'the destination')
    expect(badge(r.container)).toBeNull()
    const shared = await createProject({ name: 'Theirs too' })
    const archived = await createProject({ name: 'Old' })
    await updateProject(archived, { archived: true })
    const parked = await createTask({ title: 'Parked', priority: 1, start: 'someday' })
    const parent = await createTask({ title: 'Parent' })
    await createTask({ title: 'Subtask', priority: 1, parent_id: parent })
    await createTask({ title: 'Hidden', priority: 1, project_id: archived })
    const theirs = await createTask({ title: 'Theirs', priority: 1, project_id: shared, assignee_id: 'bob' })
    await waitFor(() => badge(r.container) === '3', 'three urgent tasks')
    expect(row(r.container).querySelector('[data-count-tone="danger"]')!.className).toContain('bg-danger')
    expect(row(r.container).textContent).toContain('3 open tasks')
    await act(async () => { await applyOps([remote('y1', theirs, 'completed_at', Date.now())]) })
    await waitFor(() => badge(r.container) === '2', 'completed on another device')
    await act(async () => { await applyOps([remote('y2', parent, 'priority', 1)]) })
    await waitFor(() => badge(r.container) === '3', 'made urgent on another device')
    await act(async () => { await updateTask(parked, { deleted_at: Date.now() }) })
    await waitFor(() => badge(r.container) === '2', 'in the trash')
    await r.unmount()
  })

  it('says its count in its name while the sidebar is icons', async () => {
    await createTask({ title: 'Now', priority: 1 })
    const r = await render(<Sidebar route={{ view: 'inbox' }} user={user} collapsed />)
    await waitFor(() => row(r.container)?.textContent?.includes('1 open task') === true, 'the count in the name on the rail')
    await r.unmount()
  })
})

describe('Urgent works as the other built-in views', () => {
  it('has an address, a shortcut, quick add, and can be the start view or the last list', async () => {
    expect(parseRoute('/urgent')).toEqual({ view: 'urgent' })
    expect(routePath({ view: 'urgent' })).toBe('/urgent')
    expect(VIEW_QUICK_ADD.urgent).toBe(true)
    expect(keysOf('go.urgent')).toBe('g Shift+U')
    expect(listOf({ view: 'urgent' })).toEqual({ view: 'urgent' })
    await setStartView('urgent')
    expect(await getStartView()).toBe('urgent')
    expect(await resolveStartView()).toEqual({ kind: 'builtin', view: 'urgent', removed: false })
  })

  it('opens from the command palette', async () => {
    navigate({ view: 'inbox' })
    const r = await render(<CommandPalette user={user} onClose={() => {}} showShortcuts={() => {}} />)
    const field = () => document.querySelector<HTMLInputElement>('[data-palette] input, [data-palette] textarea')!
    const option = () => [...document.querySelectorAll<HTMLElement>('[data-palette] [role="option"]')].find((o) => o.textContent?.includes('Go to Urgent'))
    await waitFor(() => !!field(), 'the palette')
    await type(field(), 'go to urg')
    await waitFor(() => !!option(), 'Go to Urgent')
    await click(option()!)
    await waitFor(() => location.pathname === '/urgent', 'Urgent open')
    await r.unmount()
  })

  it('opens from the keyboard and by its address, offline', async () => {
    await createTask({ title: 'Now', priority: 1 })
    navigate({ view: 'upcoming' })
    const r = await render(<Shell user={user} onLogout={() => {}} />)
    await waitFor(() => !!row(document), 'the sidebar')
    await key(document.body, 'g')
    await key(document.body, 'U', { shiftKey: true })
    await waitFor(() => location.pathname === '/urgent' && rowTitles(document).join() === 'Now', 'Urgent open')
    expect(row(document).getAttribute('aria-current')).toBe('page')
    await r.unmount()
  })

  it('the add sheet of a phone and the command bar give priority 1 too, and a priority in the line wins', async () => {
    expect(withListDefaults({ title: 'Sheet' }, { view: 'urgent' })).toMatchObject({ priority: 1 })
    expect(withListDefaults({ title: 'Sheet', priority: 3 }, { view: 'urgent' })).toMatchObject({ priority: 3 })
    await addFromBar({ title: 'Bar' }, { view: 'urgent' }, 'me')
    await addFromBar({ title: 'Bar p3', priority: 3 }, { view: 'urgent' }, 'me')
    const r = await render(<TaskListView route={{ view: 'urgent' }} userId="me" />)
    await waitFor(() => rowTitles(r.container).join() === 'Bar', 'only the P1 task')
    const field = r.container.querySelector<HTMLTextAreaElement>('[data-quick-add-row] [role=combobox]')!
    await type(field, 'Later p3')
    await key(field, 'Enter')
    await waitFor(async () => (await db.tasks.count()) === 3, 'the typed line')
    expect(Object.fromEntries((await db.tasks.toArray()).map((t) => [t.title, t.priority]))).toEqual({ Bar: 1, 'Bar p3': 3, Later: 3 })
    await r.unmount()
  })

  it('on a phone it is in the drawer by default, and a tab with its count once moved up', async () => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('min-width') ? minWidthPx(q) <= 390 : false, media: q, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia
    await createTask({ title: 'Now', priority: 1 })
    navigate({ view: 'upcoming' })
    const r = await render(<Shell user={user} onLogout={() => {}} />)
    const tabs = () => [...document.querySelectorAll('[data-tab]')].map((t) => t.getAttribute('data-tab'))
    await waitFor(() => tabs().length === 4, 'the tab bar')
    expect(tabs()).toEqual(['my-turn', 'today', 'upcoming', 'projects'])
    await act(async () => { await applyOps([{ id: 'o1', entity: 'user_prefs', entityId: 'me', field: 'sidebar_order', value: 'urgent,my-turn,today,upcoming', ts: Date.now(), device: 'laptop' } as Op]) })
    await waitFor(() => tabs().join() === 'urgent,my-turn,today,projects', 'Urgent first in the bar')
    await waitFor(() => !!document.querySelector('[data-tab="urgent"] [data-tab-count="1"]'), 'its count')
    await click(document.querySelector('[data-tab="urgent"]')!)
    await waitFor(() => location.pathname === '/urgent', 'opened by its tab')
    await r.unmount()
  })
})
