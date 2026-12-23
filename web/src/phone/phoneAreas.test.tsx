// @vitest-environment happy-dom
// Projects and areas in the Projects tab of a phone (OpenSpec change areas-sidebar, phone-ui
// "The Projects tab as cards"): projects as cards, then areas as rows, each with its add button.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../lib/db'
import { createProject, createTask, resetDeviceId } from '../lib/ops'
import type { User } from '../lib/types'
import { START_VIEW_KEY } from '../lib/views'
import { click, minWidthPx, render, type, waitFor } from '../ui/test-utils'
import { resetPanel } from '../app/panel'
import { navigate } from '../app/router'
import { Shell } from '../app/Shell'

const user = { id: 'u1', email: 'a@example.com', name: 'Ada', role: 'owner', created_at: 0 } as unknown as User
const original = window.matchMedia

beforeEach(async () => {
  await db.delete()
  await db.open()
  await db.meta.put({ key: 'userId', value: 'u1' })
  resetDeviceId()
  await db.meta.put({ key: START_VIEW_KEY, value: 'inbox' })
  resetPanel()
  localStorage.clear()
  window.matchMedia = ((q: string) => ({
    matches: q.includes('min-width') ? minWidthPx(q) <= 390 : false, media: q, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
})
afterEach(() => { window.matchMedia = original; vi.unstubAllGlobals() })

const section = (side: 'project' | 'area') => document.querySelector<HTMLElement>(`[data-projects-side="${side}"]`)!
const ids = (side: 'project' | 'area') => [...section(side).querySelectorAll('[data-project-card]')].map((c) => c.getAttribute('data-project-card'))

async function open() {
  navigate({ view: 'projects' })
  const r = await render(<Shell user={user} onLogout={() => {}} />)
  await waitFor(() => !!section('area'), 'the two sections')
  return r
}

describe('the Projects tab', () => {
  it('lists the projects, then the areas, each under its heading', async () => {
    const finance = await createProject({ name: 'Finance', flow_mode: 'area' })
    const site = await createProject({ name: 'Website' })
    await createTask({ title: 'Send the invoice', project_id: finance })
    const r = await open()
    await waitFor(() => ids('area').length === 1 && ids('project').length === 1, 'both')
    expect([ids('project'), ids('area')]).toEqual([[site], [finance]])
    expect(section('project').compareDocumentPosition(section('area')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect([...document.querySelectorAll('[data-projects-side] h2')].map((h) => h.firstChild!.textContent)).toEqual(['Projects', 'Areas'])
    expect(section('area').querySelector('[data-project-progress]')).toBeNull()
    await waitFor(() => section('area').querySelector('[data-project-count]')?.textContent === '1 open task', 'the open count')
    await r.unmount()
  })

  it('with many projects the first heading leads to the areas', async () => {
    for (let i = 0; i < 10; i++) await createProject({ name: `Client ${i}` })
    await createProject({ name: 'Finance', flow_mode: 'area' })
    const r = await open()
    await waitFor(() => ids('project').length === 10, 'the projects')
    const jump = section('project').querySelector<HTMLElement>('[data-to-areas]')!
    const into = vi.fn()
    section('area').scrollIntoView = into
    await click(jump)
    expect(into).toHaveBeenCalled()
    await r.unmount()
  })

  it('makes an area from its own button, and says what goes there while there is none', async () => {
    const r = await open()
    expect(section('area').textContent).toContain('Ongoing work, such as accounting, contracts or sales.')
    expect(section('project').querySelector('[data-to-areas]')).toBeNull()
    await click(section('area').querySelector<HTMLElement>('[data-new-area]')!)
    await waitFor(() => !!document.querySelector('[role="dialog"] input'), 'the name')
    await type(document.querySelector<HTMLInputElement>('[role="dialog"] input')!, 'Finance')
    await click([...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((b) => b.textContent === 'Create')!)
    await waitFor(async () => (await db.projects.toArray()).some((p) => p.name === 'Finance' && p.flow_mode === 'area'), 'the area')
    await r.unmount()
  })
})
