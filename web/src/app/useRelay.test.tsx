// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import { flush, render, waitFor } from '../ui/test-utils'
import { useRelay } from './useRelay'

const relay = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }))
vi.mock('../lib/relay', () => ({ startRelay: relay.start, onRelayChange: () => () => undefined, relaySnapshot: () => ({ pending: null }) }))

function Host({ on }: { on: boolean }) { useRelay(on); return null }

beforeEach(() => { vi.clearAllMocks(); relay.start.mockReturnValue(relay.stop) })

it('starts the relay once its code is in, and stops it with the sync', async () => {
  const r = await render(<Host on />)
  await waitFor(() => relay.start.mock.calls.length === 1)
  expect(relay.stop).not.toHaveBeenCalled()
  await r.rerender(<Host on={false} />)
  expect(relay.stop).toHaveBeenCalledTimes(1)
})

it('a relay whose code came in late never outlives the sync', async () => {
  const r = await render(<Host on={false} />)
  await r.rerender(<Host on />)
  await r.unmount()
  await vi.dynamicImportSettled()
  await flush()
  expect(relay.start.mock.calls.length).toBe(relay.stop.mock.calls.length)
})
