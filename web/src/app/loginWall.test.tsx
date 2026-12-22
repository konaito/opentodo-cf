// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, waitFor } from '../ui/test-utils'
import { ACCESS_CONTINUE_URL } from './loginWall'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function openSignedOut(probe: () => Promise<unknown>) {
  vi.resetModules()
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.redirect === 'manual') return probe()
    throw new TypeError('Failed to fetch')
  }))
  const { App } = await import('./App')
  const r = await render(<App />)
  return { r, login: () => r.container.querySelector(`a[href="${ACCESS_CONTINUE_URL}"]`), retry: () => r.container.querySelector('button') }
}

describe('a first start that cannot read the status', { timeout: 30000 }, () => {
  it('offers the login when a login wall redirects the request', async () => {
    const { r, login } = await openSignedOut(async () => ({ type: 'opaqueredirect' }))
    await waitFor(() => login() !== null, 'the way to the login')
    await r.unmount()
  })

  it('offers Retry when the server cannot be reached', async () => {
    const { r, login, retry } = await openSignedOut(async () => { throw new TypeError('Failed to fetch') })
    await waitFor(() => retry() !== null, 'Retry')
    expect(login()).toBeNull()
    await r.unmount()
  })
})
