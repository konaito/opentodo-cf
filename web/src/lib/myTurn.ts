// My turn (OpenSpec change my-turn): the work that needs a person, from two places.
// Tasks are this app's own; the rest is read from observation through the server and
// kept in memory only, never written to the op log.
import { ApiError, isNetworkError, request } from './api'
import { getMeta, setMeta } from './db'
import { labelKey } from './labels'
import { resettable } from './moduleState'
import { createStore } from './store'
import type { Label, Task } from './types'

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
  request: { target: string; method: string; path: string; fields: { name: string; value: string }[] } | null
  artifacts: string[]
  conversationUrl: string | null
  /** The item's page in observation, where it is answered. */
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
  /** Null until the server answered once. */
  state: ObservationView['state'] | null
  reason: FailureReason | null
  conversationsUrl: string | null
  /** The last items read; a failure keeps them. */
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

/** Reads the feed, one request at a time and at most once per MIN_GAP_MS; `now` is a person asking. */
export function refreshWorkFeed(now = false): Promise<void> {
  if (reading) return reading
  if (!now && workFeed.get().state !== null && Date.now() - lastRead < MIN_GAP_MS) return Promise.resolve()
  lastRead = Date.now()
  reading = read().finally(() => { reading = null })
  return reading
}

export type TaskLane = 'decide' | 'together' | 'running'

/** The label names that put a task in a lane, in English and Japanese (my-turn D3). */
const LANE_LABELS: Readonly<Record<TaskLane, readonly string[]>> = {
  decide: ['Decide', '判断する'],
  together: ['Together', '一緒に作る'],
  running: ['Delegated', '任せる'],
}
const LANE_ORDER: readonly TaskLane[] = ['decide', 'together', 'running']

/** The lane each label puts its tasks in, by label id. */
export function laneLabels(labels: readonly Label[]): ReadonlyMap<string, TaskLane> {
  const laneOf = new Map<string, TaskLane>()
  for (const lane of LANE_ORDER) {
    const names = new Set(LANE_LABELS[lane].map(labelKey))
    for (const l of labels) if (!l.deleted_at && names.has(labelKey(l.name))) laneOf.set(l.id, lane)
  }
  return laneOf
}

/** The open tasks of each lane; a task with labels of several lanes is in the first one only. */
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
