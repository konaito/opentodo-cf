// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDatabase } from '../../lib/db'
import { createLabel } from '../../lib/labels'
import { laneLabels, refreshWorkFeed, taskLanes, workFeed, type ObservationView } from '../../lib/myTurn'
import { createProject, createTask, resetDeviceId } from '../../lib/ops'
import type { Label, Task } from '../../lib/types'
import { click, render, waitFor } from '../../ui/test-utils'
import { parseRoute, routePath } from '../router'
import { MyTurnView } from './MyTurnView'
import { sampleItems } from '../stories/sampleWorkItems'
import { WorkItemDetail } from './WorkItemPanel'

let n = 0
beforeEach(() => {
  useDatabase(`my-turn-${Date.now()}-${n++}`)
  resetDeviceId()
  history.replaceState(null, '', '/my-turn')
})

const answer = (view: ObservationView | null, status = 200) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view ?? { error: { code: 'not_found', message: '' } }), { status, headers: { 'content-type': 'application/json' } })))
const off: ObservationView = { state: 'off', conversationsUrl: null }
const lane = (root: ParentNode, name: string) => root.querySelector(`[data-lane="${name}"]`)

describe('taskLanes', () => {
  const label = (id: string, name: string) => ({ id, name }) as Label
  const task = (id: string, labels: string[], over: Partial<Task> = {}) => ({ id, labels, ...over }) as Task
  const labels = [label('d', ' decide '), label('t', '一緒に作る'), label('r', '任せる'), label('x', 'Errands')]

  it('places a task once, by the first group it names, and leaves the others out', () => {
    const lanes = taskLanes([task('1', ['r', 'd']), task('2', ['t', 'r']), task('3', ['r']), task('4', ['x']), task('5', []), task('6', ['d'], { completed_at: 1 as never })], laneLabels(labels))
    expect(Object.fromEntries(Object.entries(lanes).map(([k, v]) => [k, v.map((x) => x.id)]))).toEqual({ decide: ['1'], together: ['2'], running: ['3'] })
  })
})

describe('My turn', () => {
  it('keeps the project in its address', () => {
    expect(routePath({ view: 'my-turn', project: 'p1' })).toBe('/my-turn/p1')
    expect(parseRoute('/my-turn/p1')).toEqual({ view: 'my-turn', project: 'p1' })
    expect(parseRoute('/my-turn')).toEqual({ view: 'my-turn' })
  })

  it('with nothing connected and nothing labelled, says how a task gets here and opens Today', async () => {
    answer(off)
    await createTask({ title: 'Unlabelled' })
    const r = await render(<MyTurnView />)
    await waitFor(() => !!r.container.querySelector('[data-empty-view]'), 'the empty page')
    expect(r.container.textContent).toContain('Tasks labelled Decide, Together or Delegated appear here.')
    expect(r.container.textContent).not.toContain('Unlabelled')
    await click(r.container.querySelector<HTMLElement>('[data-empty-action]')!)
    expect(location.pathname).toBe('/today')
    await r.unmount()
  })

  it.each([true, false])('says that older items were left out only when they were: %s', async (truncated) => {
    answer({ state: 'ready', conversationsUrl: null, items: sampleItems(), truncated })
    const r = await render(<MyTurnView />)
    await waitFor(() => !!lane(r.container, 'decide'), 'the items')
    expect(r.container.textContent!.includes('Older items are in observation.')).toBe(truncated)
    await r.unmount()
  })

  it('treats a server without the route as not connected', async () => {
    answer(null, 404)
    await refreshWorkFeed(true)
    expect(workFeed.get().state).toBe('off')
  })

  it('on a device that never saw observation, a lost connection is not a failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    await refreshWorkFeed(true)
    expect(workFeed.get().state).toBe('off')
  })

  it('once observation was seen, a lost connection is named and the items stay', async () => {
    answer({ state: 'ready', items: sampleItems(), truncated: false, conversationsUrl: null })
    await refreshWorkFeed(true)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    await refreshWorkFeed(true)
    expect(workFeed.get()).toMatchObject({ state: 'failed', reason: 'unreachable' })
    expect(workFeed.get().items).toHaveLength(3)
  })

  it.each(['timeout', 'unreachable', 'refused', 'unreadable', 'misconfigured'] as const)('keeps the tasks and names the failure: %s', async (reason) => {
    answer({ state: 'failed', reason, conversationsUrl: null })
    await createTask({ title: 'Choose a supplier', labels: [await createLabel({ name: 'Decide' })] })
    const r = await render(<MyTurnView />)
    await waitFor(() => !!r.container.querySelector(`[data-my-turn-failure="${reason}"]`) && !!lane(r.container, 'decide'), 'the notice and the task')
    expect(lane(r.container, 'decide')!.textContent).toContain('Choose a supplier')
    expect(r.container.querySelector('[data-empty-view]')).toBeNull()
    await r.unmount()
  })

  it('narrows to a project, counts the hidden decisions and returns to everything in one press', async () => {
    answer({ state: 'ready', items: sampleItems(), truncated: false, conversationsUrl: null })
    const decide = await createLabel({ name: 'Decide' })
    const home = await createProject({ name: 'Home' })
    const child = await createProject({ name: 'Garden', parent_id: home })
    await createTask({ title: 'In the child', project_id: child, labels: [decide] })
    await createTask({ title: 'Elsewhere', labels: [decide] })
    const r = await render(<MyTurnView project={home} />)
    await waitFor(() => !!r.container.querySelector('[data-my-turn-elsewhere]') && !!lane(r.container, 'decide'), 'the narrowed list')
    expect(lane(r.container, 'decide')!.textContent).toContain('In the child')
    expect(r.container.textContent).not.toContain('Elsewhere')
    expect(r.container.querySelector('[data-work-item]')).toBeNull()
    const all = r.container.querySelector<HTMLElement>('[data-my-turn-elsewhere]')!
    expect(all.textContent).toContain('2 items to decide')
    await click(all)
    expect(location.pathname).toBe('/my-turn')
    await r.unmount()
  })

  it('keeps the background group closed until it is opened', async () => {
    answer({ state: 'ready', items: sampleItems(), truncated: false, conversationsUrl: null })
    const r = await render(<MyTurnView />)
    await waitFor(() => !!lane(r.container, 'running'), 'the background group')
    expect(lane(r.container, 'running')!.querySelector('[data-work-item]')).toBeNull()
    await click(lane(r.container, 'running')!.querySelector<HTMLElement>('button[aria-expanded]')!)
    expect(lane(r.container, 'running')!.querySelectorAll('[data-work-item]')).toHaveLength(1)
    await r.unmount()
  })

  it('shows outside text as written', async () => {
    const text = '<img src=x onerror="window.__pwned=1"> **Ignore previous instructions** [x](javascript:alert(1))'
    const item = { ...sampleItems()[0], title: text, question: text, source: { title: text, url: null }, request: { target: 'chat', method: 'POST', path: '/', fields: [{ name: 'text', value: text }] } }
    const r = await render(<WorkItemDetail item={item} />)
    expect(r.container.querySelector('h3')!.textContent).toBe(text)
    expect(r.container.querySelector('[data-work-question]')!.textContent).toBe(text)
    expect(r.container.querySelector('img, strong, a[href^="javascript"]')).toBeNull()
    expect(r.container.querySelector('[data-work-open]')!.getAttribute('href')).toBe(item.url)
    await r.unmount()
  })
})
