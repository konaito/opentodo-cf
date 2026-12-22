import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthStatus } from '../lib/types'
import { AuthScreen } from './AuthScreen'
import { ACCESS_CONTINUE_URL, passLoginWall } from './loginWall'

const base: AuthStatus = { setupRequired: false, signupAllowed: false, authenticated: false, user: null, version: 'test', accessAuth: true }
const signOutUrl = 'https://todo.example.com/cdn-cgi/access/logout?returnTo=x'
const render = (status: AuthStatus) => renderToStaticMarkup(<AuthScreen status={status} onAuthenticated={() => {}} />)

afterEach(() => vi.unstubAllGlobals())

describe('sign-in behind Cloudflare Access', () => {
  it('continues through an address the service worker leaves to the server', () => {
    expect(ACCESS_CONTINUE_URL).toMatch(/^\/api\//)
    expect(render(base)).toContain(`href="${ACCESS_CONTINUE_URL}"`)
  })

  it('names the refused address and offers only another one', () => {
    const html = render({ ...base, accessRefused: { email: 'old@example.com', signOutUrl } })
    expect(html).toContain('data-access-refused')
    expect(html).toContain('old@example.com')
    expect(html).toContain(`href="${signOutUrl}"`)
    expect(html).not.toContain(`href="${ACCESS_CONTINUE_URL}"`)
  })
})

describe('passLoginWall', () => {
  function stub(answer: () => Promise<unknown>) {
    const assign = vi.fn()
    vi.stubGlobal('fetch', vi.fn(answer))
    vi.stubGlobal('location', { assign })
    return assign
  }

  it('goes to the login when the wall redirects the status request', async () => {
    const assign = stub(async () => ({ type: 'opaqueredirect' }))
    expect(await passLoginWall()).toBe(true)
    expect(assign).toHaveBeenCalledWith(ACCESS_CONTINUE_URL)
  })

  it('stays on the page when the server answers or cannot be reached', async () => {
    for (const answer of [async () => ({ type: 'basic' }), async () => { throw new TypeError('offline') }]) {
      const assign = stub(answer)
      expect(await passLoginWall()).toBe(false)
      expect(assign).not.toHaveBeenCalled()
    }
  })
})
