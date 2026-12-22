// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import { flush, render, waitFor } from '../ui/test-utils'
import { RelayConfirm, useRelay } from './relayParts'

const relay = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), sync: { state: 'idle', lastSyncedAt: null as number | null } }))
vi.mock('../lib/relay', () => ({
  startRelay: relay.start, onRelayChange: () => () => undefined,
  relaySnapshot: () => pendingState,
}))
vi.mock('../lib/sync', () => ({ useSyncStatus: () => relay.sync }))
const pendingState = { pending: { op: 'decrypt', tool: 'list_tasks', items: [], decide: () => undefined } }

function Host({ on }: { on: boolean }) { useRelay(on); return <RelayConfirm /> }
const settle = async () => { await vi.dynamicImportSettled(); await flush() }

beforeEach(() => { vi.clearAllMocks(); relay.start.mockReturnValue(relay.stop); relay.sync = { state: 'idle', lastSyncedAt: null } })

it('waits for the first exchange, then starts, shows a waiting request, and stops with the sync', async () => {
  const r = await render(<Host on />)
  relay.sync = { state: 'syncing', lastSyncedAt: null }
  await r.rerender(<Host on />)
  await settle()
  expect(relay.start).not.toHaveBeenCalled()
  relay.sync = { state: 'idle', lastSyncedAt: 1 }
  await r.rerender(<Host on />)
  await waitFor(() => !!document.querySelector('[data-relay-apply]'))
  expect(relay.start).toHaveBeenCalledTimes(1)
  await r.rerender(<Host on={false} />)
  expect(relay.stop).toHaveBeenCalledTimes(1)
  expect(document.querySelector('[data-relay-apply]')).toBeNull()
})

it('starts offline too, and keeps running while a later exchange is on', async () => {
  relay.sync = { state: 'offline', lastSyncedAt: null }
  const r = await render(<Host on />)
  await waitFor(() => relay.start.mock.calls.length === 1)
  relay.sync = { state: 'syncing', lastSyncedAt: null }
  await r.rerender(<Host on />)
  expect(relay.stop).not.toHaveBeenCalled()
})

it('a start that comes in after the sync ended never runs', async () => {
  relay.sync = { state: 'offline', lastSyncedAt: null }
  const r = await render(<Host on={false} />)
  await r.rerender(<Host on />)
  await r.unmount()
  await settle()
  expect(relay.start.mock.calls.length).toBe(relay.stop.mock.calls.length)
})
