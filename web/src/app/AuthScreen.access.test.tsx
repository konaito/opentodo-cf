import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AuthStatus } from '../lib/types'
import { AuthScreen } from './AuthScreen'
import { ACCESS_CONTINUE_URL } from './loginWall'

const base: AuthStatus = { setupRequired: false, signupAllowed: false, authenticated: false, user: null, version: 'test', accessAuth: true }
const signOutUrl = 'https://todo.example.com/cdn-cgi/access/logout?returnTo=x'
const render = (status: AuthStatus) => renderToStaticMarkup(<AuthScreen status={status} onAuthenticated={() => {}} />)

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
