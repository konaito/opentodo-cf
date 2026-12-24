// @vitest-environment happy-dom
// Projects and Areas in the sidebar (OpenSpec change areas-sidebar, app-shell "Areas group"):
// two groups with their own heading, add, fold and order; no Favourites group and no pin item.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../lib/db'
import { pin } from '../lib/favourites'
import { createLabel } from '../lib/labels'
import { setMethodMode } from '../lib/method/mode'
import { createProject, createTask, resetDeviceId, updateProject } from '../lib/ops'
import type { User } from '../lib/types'
import { createView, START_VIEW_KEY } from '../lib/views'
import { click, flush, key, render, spokenText, type, waitFor } from '../ui/test-utils'
import { resetPanel } from './panel'
import { navigate } from './router'
import { Sidebar } from './Sidebar'
import { ViewsView } from './ViewsView'
import { LabelsView } from './LabelsView'

const user = { id: 'u1', email: 'a@example.com', name: 'Ada', role: 'owner', created_at: 0 } as unknown as User

beforeEach(async () => {
  await db.delete()
  await db.open()
  resetDeviceId()
  await db.meta.put({ key: START_VIEW_KEY, value: 'inbox' })
  localStorage.clear()
  resetPanel()
  navigate({ view: 'inbox' })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
})
afterEach(() => vi.unstubAllGlobals())

const group = (name: string) => document.querySelector<HTMLElement>(`[data-sidebar-group="${name}"]`)
const names = (name: string) => [...group(name)?.querySelectorAll('[data-project-id]') ?? []].map((b) => b.querySelector('.truncate')?.textContent)
const heading = (name: string) => group(name)!.querySelector<HTMLButtonElement>('[data-sidebar-group-header] button[aria-expanded]')!
const button = (root: ParentNode | null, label: string) => root?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? null
const area = (name: string) => createProject({ name, flow_mode: 'area' })

async function open() {
  const r = await render(<Sidebar route={{ view: 'inbox' }} user={user} />)
  await waitFor(() => !!group('Areas'), 'the Areas group')
  return r
}

describe('Projects and Areas', () => {
  it('Areas come after Projects; a sub-project follows the project at its top', async () => {
    const site = await createProject({ name: 'Website' })
    await createProject({ name: 'Upkeep', parent_id: site, flow_mode: 'area' })
    const finance = await area('Finance')
    await createProject({ name: 'Invoices', parent_id: finance })
    await db.meta.put({ key: 'collapsedProjects.initialised', value: true })
    const r = await open()
    await waitFor(() => names('Areas').length === 2 && names('Projects').length === 2, 'both trees')
    expect([...document.querySelectorAll('[data-sidebar-group]')].map((g) => g.getAttribute('data-sidebar-group'))).toEqual(['Projects', 'Areas'])
    expect(names('Projects')).toEqual(['Website', 'Upkeep'])
    expect(names('Areas')).toEqual(['Finance', 'Invoices'])
    await r.unmount()
  })

  it('with no area the heading, its add button and one line saying what goes there stay', async () => {
    const r = await open()
    expect(button(group('Areas'), 'New area')).not.toBeNull()
    expect(group('Areas')!.querySelector('[data-areas-empty]')!.textContent).toBe('Ongoing work, such as accounting, contracts or sales.')
    expect(await db.projects.count()).toBe(0)
    await r.unmount()
  })

  it('New area writes an area at the top level and opens it, under Simple lists too', async () => {
    await setMethodMode('lists')
    const r = await open()
    await click(button(group('Areas'), 'New area')!)
    await waitFor(() => !!group('Areas')!.querySelector('[data-new-project-form] input'), 'the form')
    expect(group('Projects')!.querySelector('[data-new-project-form]')).toBeNull()
    await type(group('Areas')!.querySelector<HTMLInputElement>('[data-new-project-form] input')!, 'Finance')
    await click(group('Areas')!.querySelector<HTMLElement>('[data-new-project-form] button[type="submit"]')!)
    await waitFor(() => names('Areas').includes('Finance'), 'the area')
    const row = (await db.projects.toArray())[0]
    expect(row).toMatchObject({ name: 'Finance', flow_mode: 'area', parent_id: null })
    expect(location.pathname).toBe(`/project/${row.id}`)
    expect(group('Areas')!.querySelector('[data-areas-empty]')).toBeNull()
    await r.unmount()
  })

  it('each group folds on its own, says how many it holds, and stays folded on this device', async () => {
    await createProject({ name: 'Website' })
    const finance = await area('Finance')
    await area('Sales')
    await createProject({ name: 'Invoices', parent_id: finance })
    const r = await open()
    await click(heading('Areas'))
    expect(names('Areas')).toEqual([])
    expect(group('Areas')!.querySelector('[data-group-count]')!.textContent).toBe('2')
    expect(names('Projects')).toEqual(['Website'])
    await click(heading('Projects'))
    expect(group('Projects')!.querySelector('[data-group-count]')!.textContent).toBe('1')
    await r.unmount()
    const again = await open()
    expect(heading('Areas').getAttribute('aria-expanded')).toBe('false')
    await again.unmount()
  })

  it('Alt+↑ reorders the areas and leaves the projects where they are', async () => {
    await area('Contracts')
    await createProject({ name: 'Website' })
    const sales = await area('Sales')
    const projects = async () => (await db.projects.toArray()).filter((p) => p.flow_mode !== 'area').map((p) => p.position)
    const before = await projects()
    const r = await open()
    await waitFor(() => names('Areas').length === 2, 'the areas')
    const rowOf = () => document.querySelector<HTMLElement>(`[data-project-id="${sales}"]`)!
    rowOf().focus()
    await key(rowOf(), 'ArrowUp', { altKey: true })
    await waitFor(() => names('Areas').join() === 'Sales,Contracts', 'the new order')
    expect(await projects()).toEqual(before)
    await r.unmount()
  })

  it('changing the flow moves a project to the other group and back', async () => {
    const id = await createProject({ name: 'Finance' })
    const r = await open()
    await waitFor(() => names('Projects').length === 1, 'a project')
    await updateProject(id, { flow_mode: 'area' })
    await waitFor(() => names('Areas').join() === 'Finance' && names('Projects').length === 0, 'an area')
    await updateProject(id, { flow_mode: 'parallel' })
    await waitFor(() => names('Projects').join() === 'Finance' && names('Areas').length === 0, 'a project again')
    await r.unmount()
  })

  it('an area counts its open tasks as a project does, its sub-projects included while folded', async () => {
    const finance = await area('Finance')
    const invoices = await createProject({ name: 'Invoices', parent_id: finance })
    await createTask({ title: 'Close the month', project_id: finance })
    await createTask({ title: 'Send', project_id: invoices })
    const r = await open()
    await waitFor(() => document.querySelector(`[data-project-id="${finance}"] [data-open-count]`)?.getAttribute('data-open-count') === '2', 'the count')
    expect(spokenText(document.querySelector(`[data-project-id="${finance}"]`)!)).toBe('Finance, 2 open tasks')
    await r.unmount()
  })

  it('the find field lists the projects, then the areas, in the order the arrows walk', async () => {
    await area('Alpha area')
    await createProject({ name: 'Alpha project' })
    const r = await open()
    await click(button(group('Projects'), 'Find in the sidebar')!)
    await waitFor(() => !!document.querySelector('[data-sidebar-find] input'), 'the field')
    const field = document.querySelector<HTMLInputElement>('[data-sidebar-find] input')!
    await type(field, 'alpha')
    await waitFor(() => names('Projects').length === 1 && names('Areas').length === 1, 'both matches')
    const active = () => document.querySelector('[data-find-active] .truncate')?.textContent
    expect(active()).toBe('Alpha project')
    await key(field, 'ArrowDown')
    await waitFor(() => active() === 'Alpha area', 'the area next')
    await type(field, 'alpha p')
    await waitFor(() => group('Areas') === null, 'no Areas group without a match')
    await r.unmount()
  })
})

describe('no Favourites group', () => {
  it('pins stay stored, show no group, and what was pinned is still one page away', async () => {
    const label = await createLabel({ name: 'errand' })
    const view = await createView({ name: 'Deep work', query: 'p1', pinned: true })
    const site = await createProject({ name: 'Website' })
    await pin('label', label)
    await pin('project', site)
    await pin('list', 'someday')
    const stored = (await db.userPrefs.get('me'))!.favourites
    const r = await open()
    await waitFor(() => !!group('Labels') && !!group('Views'), 'the groups')
    await flush()
    expect(group('Favourites')).toBeNull()
    expect(document.querySelector('[data-favourite]')).toBeNull()
    expect((await db.userPrefs.get('me'))!.favourites).toBe(stored)
    expect((await db.views.get(view))!.pinned).toBe(true)
    await click(heading('Labels'))
    await waitFor(() => !!document.querySelector(`[data-label-row="${label}"]`), 'the label in its own group')
    await click(heading('Views'))
    await waitFor(() => !!document.querySelector(`[data-view-id="${view}"]`), 'the view in its own group')
    await r.unmount()
    const views = await render(<ViewsView />)
    await waitFor(() => !!views.container.querySelector('[data-builtin-view="someday"]') && views.container.textContent!.includes('Deep work'), 'both on the Views page')
    expect(views.container.querySelector('[data-builtin-view="someday"] button[aria-haspopup]')).toBeNull()
    await views.unmount()
    const labels = await render(<LabelsView route={{ view: 'labels' }} />)
    await waitFor(() => !!labels.container.querySelector(`[data-label-row="${label}"]`), 'the label on its page')
    await labels.unmount()
  })
})
