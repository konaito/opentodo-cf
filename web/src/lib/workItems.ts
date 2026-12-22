import { db } from './db'
import { t } from './i18n'
import { workFeed, type WorkItem } from './myTurn'
import { getDeviceId } from './ops'
import type { UserPrefs } from './types'
import { applyBatch } from './undo'
import type { UndoableResult } from './undoActions'
import { USER_PREFS_ID } from './userPrefs'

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

export async function clearFailureUndoable(item: WorkItem, now = Date.now()): Promise<UndoableResult> {
  await getDeviceId()
  const cleared = readCleared(await db.userPrefs.get(USER_PREFS_ID))
  const label = t('Cleared from My turn')
  const patch = { my_turn_cleared: clearedValue(cleared, item, workFeed.get().items, now) }
  const entry = await applyBatch([{ entity: 'user_prefs', entityId: USER_PREFS_ID, patch, base: { my_turn_cleared: '' } }], { source: 'action', label })
  return { entry, label }
}

/** `null` leaves the repository without a project. */
export async function linkRepoUndoable(repo: string, projectId: string | null, label: string): Promise<UndoableResult> {
  await getDeviceId()
  const reposOf = new Map((await db.prefs.toArray()).map((p) => [p.id, p.repos ?? []]))
  const next = new Map([...reposOf].filter(([, repos]) => repos.includes(repo)).map(([id, repos]) => [id, repos.filter((r) => r !== repo)]))
  if (projectId) next.set(projectId, [...(next.get(projectId) ?? reposOf.get(projectId) ?? []), repo])
  const changes = [...next].map(([entityId, repos]) => ({ entity: 'project_prefs' as const, entityId, patch: { repos }, base: { repos: [] } }))
  return { entry: await applyBatch(changes, { source: 'action', label }), label }
}
