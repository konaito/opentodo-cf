// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, useDatabase } from '../../lib/db'
import { createLabel } from '../../lib/labels'
import { laneLabels, refreshWorkFeed, taskLanes, workFeed, type ObservationView } from '../../lib/myTurn'
import { applyOps, createProject, createTask, resetDeviceId } from '../../lib/ops'
import { undoBatch } from '../../lib/undo'
import type { Label, Task } from '../../lib/types'
import { clearedValue, readCleared } from '../../lib/workItems'
import { click, render, waitFor } from '../../ui/test-utils'
import { parseRoute, routePath } from '../router'
import { MyTurnView } from './MyTurnView'
import { sampleFailure, sampleItems } from '../stories/sampleWorkItems'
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
    expect(all.textContent).toContain('2 more to decide')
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

describe('failures', () => {
  const HOUR = 60 * 60_000
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
  const ready = (items: ReturnType<typeof sampleItems>) => answer({ state: 'ready', conversationsUrl: null, truncated: false, items })
  const row = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-work-item="${id}"]`)
  const ids = (root: ParentNode) => [...root.querySelectorAll('[data-work-item]')].map((el) => el.getAttribute('data-work-item'))
  const show = async (project?: string) => {
    await refreshWorkFeed(true)
    return render(<MyTurnView project={project} />)
  }
  const clearButton = (root: ParentNode, id: string) => row(root, id)!.closest('li')!.querySelector<HTMLElement>('[data-work-clear]')
  afterEach(() => vi.useRealTimers())

  it('names the work and its repository', async () => {
    ready([sampleFailure()])
    const r = await show()
    await waitFor(() => !!row(r.container, 'execution:h_2:4'), 'the failure')
    expect(row(r.container, 'execution:h_2:4')!.textContent).toContain('Dates are one day off in the weekly report')
    expect(row(r.container, 'execution:h_2:4')!.textContent).toContain('example/app · No pull request was opened.')
    await r.unmount()
  })

  it('waits in the background until it can be retried, and returns by itself when the time passes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    ready([sampleFailure({ retryAt: new Date(Date.now() + 60_000).toISOString() })])
    const r = await show()
    await waitFor(() => !!lane(r.container, 'running'), 'the background group')
    expect(lane(r.container, 'decide')).toBeNull()
    expect(lane(r.container, 'running')!.textContent).toContain('1 can’t be retried yet')
    await click(lane(r.container, 'running')!.querySelector<HTMLElement>('button[aria-expanded]')!)
    expect(row(r.container, 'execution:h_2:4')!.textContent).toContain('Can be retried from ')
    expect(lane(r.container, 'running')!.textContent).not.toContain('running')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    vi.advanceTimersByTime(90_000)
    await waitFor(() => !!lane(r.container, 'decide'), 'the failure in Decide')
    expect(lane(r.container, 'running')).toBeNull()
    expect(row(r.container, 'execution:h_2:4')!.textContent).toContain('Can be retried now')
    await r.unmount()
  })

  it.each([
    ['has passed', -HOUR, 'Can be retried now'],
    ['is ahead', HOUR, 'Can be retried from '],
    ['is unknown', null, null],
  ])('says in the panel whether a failure can be retried when its time %s', async (_, offset, said) => {
    const r = await render(<WorkItemDetail item={sampleFailure({ retryAt: offset === null ? null : ago(-offset) })} />)
    if (said) expect(r.container.textContent).toContain(said)
    else expect(r.container.textContent).not.toContain('Can be retried')
    await r.unmount()
  })

  it('keeps Failed on the row of a failure without a time to retry', async () => {
    ready([sampleFailure()])
    const r = await show()
    await waitFor(() => !!row(r.container, 'execution:h_2:4'), 'the failure')
    expect(row(r.container, 'execution:h_2:4')!.textContent).toMatch(/Failed$/)
    await r.unmount()
  })

  it('clears a failure in one press and brings it back with Undo; nothing else can be cleared', async () => {
    ready([...sampleItems(), sampleFailure({ failedAt: ago(HOUR) })])
    const r = await show()
    await waitFor(() => !!row(r.container, 'execution:h_2:4'), 'the failure')
    for (const item of sampleItems().slice(0, 2)) expect(clearButton(r.container, item.id)).toBeNull()
    await click(clearButton(r.container, 'execution:h_2:4')!)
    await waitFor(() => !row(r.container, 'execution:h_2:4'), 'the failure to leave')
    expect(ids(r.container)).toHaveLength(2)
    const ops = (await db.outbox.toArray()).filter((o) => o.field === 'my_turn_cleared')
    expect(ops).toHaveLength(1)
    expect(String(ops[0].value)).not.toMatch(/example|weekly|pull request/)
    await undoBatch((await db.assistantUndo.toArray()).at(-1)!.id)
    await waitFor(() => !!row(r.container, 'execution:h_2:4'), 'the failure to return')
    await r.unmount()
  })

  it('leaves out what another device cleared, until the same work fails again', async () => {
    const failedAt = ago(HOUR)
    ready([sampleFailure({ failedAt }), sampleFailure({ id: 'execution:h_2:9', failedAt })])
    await applyOps([{ id: 'o1', entity: 'user_prefs', entityId: 'me', field: 'my_turn_cleared', value: JSON.stringify({ 'execution:h_2:4': Date.parse(failedAt) }), ts: Date.now(), device: 'laptop' }] as never)
    const r = await show()
    await waitFor(() => !!row(r.container, 'execution:h_2:9'), 'the other failure')
    expect(ids(r.container)).toEqual(['execution:h_2:9'])
    ready([sampleFailure({ failedAt: ago(0) }), sampleFailure({ id: 'execution:h_2:9', failedAt })])
    await refreshWorkFeed(true)
    await waitFor(() => !!row(r.container, 'execution:h_2:4'), 'the retried run that failed again')
    await r.unmount()
  })

  it('keeps no record of failures that left the list', () => {
    const now = Date.now()
    const DAY = 24 * HOUR
    const listed = sampleFailure({ id: 'listed', failedAt: new Date(now - 20 * DAY).toISOString() })
    const next = sampleFailure({ id: 'next', failedAt: new Date(now).toISOString() })
    const old = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`old:${i}`, now - 9 * DAY]))
    const value = clearedValue({ ...old, listed: now - 20 * DAY, recent: now - DAY }, next, [listed, next], now)
    expect(Object.keys(JSON.parse(value))).toEqual(['listed', 'recent', 'next'])
  })

  it.each(['', 'not json', '[]', 'null', '{"a":"b"}', undefined])('reads %s as nothing cleared', (value) => {
    expect(readCleared({ my_turn_cleared: value })).toEqual({})
  })

  it('links repositories to projects from the item, and narrows to them with the sub-projects', async () => {
    const home = await createProject({ name: 'Home' })
    const garden = await createProject({ name: 'Garden', parent_id: home })
    const items = [
      sampleFailure({ id: 'app', repo: 'example/app' }), sampleFailure({ id: 'site', repo: 'example/site' }),
      sampleFailure({ id: 'plants', repo: 'example/plants' }), sampleFailure({ id: 'other', repo: 'example/other' }), sampleFailure({ id: 'none', repo: null }),
    ].map((i) => ({ ...i, failedAt: ago(HOUR) }))
    ready(items)
    const pick = async (item: (typeof items)[number], name: string) => {
      const d = await render(<WorkItemDetail item={item} />)
      await waitFor(() => !!d.container.querySelector('[data-work-project] button'), 'the project field')
      await click(d.container.querySelector<HTMLElement>('[data-work-project] button')!)
      const option = () => [...document.querySelectorAll<HTMLElement>('[role=option]')].find((o) => o.textContent!.includes(name))
      await waitFor(() => !!option(), `the option ${name}`)
      await click(option()!)
      await waitFor(() => d.container.querySelector('[data-work-project] button')!.textContent!.includes(name), 'the choice')
      await d.unmount()
    }
    await pick(items[0], 'Garden')
    await pick(items[0], 'Home')
    await pick(items[1], 'Home')
    await pick(items[2], 'Garden')
    expect((await db.prefs.get(home))!.repos).toEqual(['example/app', 'example/site'])
    expect((await db.prefs.get(garden))!.repos).toEqual(['example/plants'])
    const r = await show(home)
    await waitFor(() => ids(r.container).length === 3, 'the linked items')
    expect(ids(r.container)).toEqual(['app', 'site', 'plants'])
    expect(r.container.querySelector('[data-my-turn-elsewhere]')!.textContent).toContain('2 more')
    await r.unmount()
  })

  it('links the title to its source instead of naming it twice', async () => {
    const same = await render(<WorkItemDetail item={sampleFailure()} />)
    expect(same.container.querySelector('h3 a')!.getAttribute('href')).toBe('https://github.com/example/app/issues/12')
    expect(same.container.textContent).not.toContain('Source')
    await same.unmount()
    const other = await render(<WorkItemDetail item={sampleItems()[0]} />)
    expect(other.container.querySelector('h3 a')).toBeNull()
    expect(other.container.textContent).toContain('Source')
    await other.unmount()
  })

  it('offers no project for an item without a repository, and says how often the work failed', async () => {
    const r = await render(<WorkItemDetail item={sampleFailure({ repo: null })} />)
    expect(r.container.querySelector('[data-work-project]')).toBeNull()
    expect(r.container.textContent).toContain('Failed 3 times in a row')
    await r.unmount()
  })
})
