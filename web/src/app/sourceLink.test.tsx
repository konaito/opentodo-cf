// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { User } from '../lib/types'
import { SOURCE_PATH } from '../lib/website'
import { render, waitFor } from '../ui/test-utils'
import { AboutSection } from './AboutSection'
import { SettingsList } from './SettingsView'
import { REPO_URL } from './WelcomeDialog'

const user: User = { id: 'u1', email: 'sam@example.com', name: 'Sam', role: 'member', createdAt: 1 }
const hrefs = (label: string) => [...document.querySelectorAll('a')].filter((a) => a.textContent === label).map((a) => a.getAttribute('href'))

beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 }))) })
afterEach(() => { vi.unstubAllGlobals() })

it('the settings footer links the running source and upstream', async () => {
  const r = await render(<SettingsList user={user} />)
  expect(hrefs('Source code')).toEqual([SOURCE_PATH])
  expect(hrefs('OpenTodo')).toEqual([REPO_URL])
  await r.unmount()
})

it('About links the running source and upstream', async () => {
  const r = await render(<AboutSection user={user} />)
  await waitFor(() => document.querySelector('[data-about-link]') !== null)
  expect(hrefs('Source code')).toEqual([SOURCE_PATH])
  expect(hrefs('GitHub')).toEqual([REPO_URL])
  await r.unmount()
})
