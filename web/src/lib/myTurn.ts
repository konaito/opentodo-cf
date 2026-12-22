// Privacy: what observation answers stays in memory. Only the opaque id and the time of a cleared
// failure, and the name of a repository the person linked to a project, are written (my-turn-work-items D3, D4).
import { ApiError, isNetworkError, request } from './api'
import { getMeta, setMeta } from './db'
import { labelKey } from './labels'
import { resettable } from './moduleState'
import { createStore } from './store'
import type { Label, Task, UserPrefs } from './types'

export type FailureReason = 'timeout' | 'unreachable' | 'refused' | 'unreadable' | 'misconfigured'

export interface WorkItem {
  id: string
  lane: 'decide' | 'running'
  kind: 'approval' | 'review' | 'question' | 'failed' | 'run'
  title: string | null
  question: string | null
  error: string | null
  runState: 'queued' | 'running' | null
  source: { title: string; url: string | null } | null
  repo: string | null
  hookName: string | null
  failures: number
  failedAt: string | null
  retryAt: string | null
  request: { target: string; method: string; path: string; fields: { name: string; value: string }[] } | null
  artifacts: string[]
  conversationUrl: string | null
  url: string
  createdAt: string | null
  expiresAt: string | null
}

export type ObservationView = { conversationsUrl: string | null } & (
  | { state: 'off' }
  | { state: 'failed'; reason: FailureReason }
  | { state: 'ready'; items: WorkItem[]; truncated: boolean }
)

export interface WorkFeed {
  state: ObservationView['state'] | null
  reason: FailureReason | null
  conversationsUrl: string | null
  items: WorkItem[]
  truncated: boolean
}

const EMPTY: WorkFeed = { state: null, reason: null, conversationsUrl: null, items: [], truncated: false }
export const workFeed = createStore<WorkFeed>('myTurnFeed', EMPTY)

const CONNECTED_KEY = 'myTurnConnected'
const MIN_GAP_MS = 15_000
let lastRead = 0
let reading: Promise<void> | null = null
resettable('myTurnReading', () => { lastRead = 0; reading = null })

async function read(): Promise<void> {
  const failed = (reason: FailureReason) => workFeed.update((f) => ({ ...f, state: 'failed', reason }))
  try {
    const view = await request<ObservationView>('GET', '/api/v1/my-turn')
    await setMeta(CONNECTED_KEY, view.state !== 'off')
    if (view.state === 'failed') workFeed.update((f) => ({ ...f, state: 'failed', reason: view.reason, conversationsUrl: view.conversationsUrl }))
    else workFeed.set({ state: view.state, reason: null, conversationsUrl: view.conversationsUrl, items: view.state === 'ready' ? view.items : [], truncated: view.state === 'ready' && view.truncated })
  } catch (err) {
    // The Go server has no such route: tasks only.
    if (err instanceof ApiError && err.status === 404) workFeed.set({ ...EMPTY, state: 'off' })
    else if (isNetworkError(err) && !(await getMeta(CONNECTED_KEY, false))) workFeed.set({ ...EMPTY, state: 'off' })
    else failed(isNetworkError(err) ? 'unreachable' : 'unreadable')
  }
}

export function refreshWorkFeed(now = false): Promise<void> {
  if (reading) return reading
  if (!now && workFeed.get().state !== null && Date.now() - lastRead < MIN_GAP_MS) return Promise.resolve()
  lastRead = Date.now()
  reading = read().finally(() => { reading = null })
  return reading
}

export const waitsForRetry = (item: WorkItem, now: number): boolean => item.kind === 'failed' && item.retryAt !== null && Date.parse(item.retryAt) > now

export const itemLane = (item: WorkItem, now: number): WorkItem['lane'] => (waitsForRetry(item, now) ? 'running' : item.lane)

export type ClearedFailures = Readonly<Record<string, number>>

export function readCleared(row: Partial<UserPrefs> | null | undefined): ClearedFailures {
  let parsed: unknown
  try {
    parsed = JSON.parse(row?.my_turn_cleared || '{}')
  } catch {
    return {}
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, number] => typeof e[1] === 'number'))
}

const failedTime = (item: WorkItem): number => Date.parse(item.failedAt ?? '')

export const canClear = (item: WorkItem): boolean => item.kind === 'failed' && !Number.isNaN(failedTime(item))

export const isCleared = (item: WorkItem, cleared: ClearedFailures): boolean => canClear(item) && cleared[item.id] >= failedTime(item)

/** Longer than the seven days observation's failures stay in the list, for a clock that is off. */
const KEEP_CLEARED_MS = 8 * 24 * 60 * 60_000

export function clearedValue(cleared: ClearedFailures, item: WorkItem, listed: readonly WorkItem[], now: number): string {
  const ids = new Set(listed.map((i) => i.id))
  const kept = Object.entries(cleared).filter(([id, at]) => id !== item.id && (ids.has(id) || now - at < KEEP_CLEARED_MS))
  return JSON.stringify(Object.fromEntries([...kept, [item.id, failedTime(item)]]))
}

export type TaskLane = 'decide' | 'together' | 'running'

const LANE_LABELS: Readonly<Record<TaskLane, readonly string[]>> = {
  decide: ['Decide', '判断する'],
  together: ['Together', '一緒に作る'],
  running: ['Delegated', '任せる'],
}
const LANE_ORDER: readonly TaskLane[] = ['decide', 'together', 'running']

export function laneLabels(labels: readonly Label[]): ReadonlyMap<string, TaskLane> {
  const laneOf = new Map<string, TaskLane>()
  for (const lane of LANE_ORDER) {
    const names = new Set(LANE_LABELS[lane].map(labelKey))
    for (const l of labels) if (!l.deleted_at && names.has(labelKey(l.name))) laneOf.set(l.id, lane)
  }
  return laneOf
}

export function taskLanes(tasks: readonly Task[], laneOf: ReadonlyMap<string, TaskLane>): Record<TaskLane, Task[]> {
  const out: Record<TaskLane, Task[]> = { decide: [], together: [], running: [] }
  for (const task of tasks) {
    if (task.completed_at || task.deleted_at) continue
    const lanes = new Set(task.labels.map((id) => laneOf.get(id)))
    const lane = LANE_ORDER.find((l) => lanes.has(l))
    if (lane) out[lane].push(task)
  }
  return out
}
