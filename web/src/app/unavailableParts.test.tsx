// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { featureOn, type FeatureId } from '../lib/features'
import { setHosted } from '../lib/hosted'
import { refreshNotifications } from '../lib/notifications'
import type { User } from '../lib/types'
import { isAvailable, PARTS, setUnavailable } from '../lib/unavailable'
import { click, render, waitFor } from '../ui/test-utils'
import { commands, type PaletteContext } from './palette/registry'
import { offeredRoute, routeOffered } from './routeParts'
import { searchSettingsRanked, visibleEntries } from './settingsIndex'
import { SettingsView } from './SettingsView'
import { sectionLine, SETTINGS_SECTIONS, visiblePages, visibleSections } from './settingsSections'
import { moreEntriesOf } from './sidebarDestinations'

const owner: User = { id: 'u1', email: 'owner@example.com', name: 'Owner', role: 'owner', createdAt: 1 }
const member: User = { ...owner, role: 'member' }
const asked = vi.fn(async (_url: unknown) => new Response('{}', { status: 404 }))
const requests = () => asked.mock.calls.map(([url]) => String(url instanceof Request ? url.url : url))
const pagesOf = (user: User) => Object.fromEntries(visibleSections(user).map((s) => [s.id, visiblePages(user, s).map((p) => p.id)]))
const more = () => moreEntriesOf({ shared: true, reviewDot: null, reviewText: '', unreadBadge: null, unreadTotal: 0, ask: false, on: (id) => !id || featureOn(undefined, id) }).map((m) => m.id)

beforeEach(() => {
  asked.mockClear()
  vi.stubGlobal('fetch', asked)
})
afterEach(() => {
  setHosted(false)
  setUnavailable([])
  vi.unstubAllGlobals()
})

async function open(path: string, user = member) {
  history.replaceState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
  const [, , section, page] = path.split('/')
  const r = await render(<SettingsView user={user} onLogout={() => {}} section={section as never} page={page} />)
  await waitFor(() => !!r.container.querySelector('[data-settings-section]'), 'a settings page')
  return r
}

describe('a server that lacks nothing', () => {
  it('shows every page, entry and destination', () => {
    setUnavailable(undefined)
    expect(pagesOf(owner).server.length).toBeGreaterThan(5)
    expect(pagesOf(owner).ai).toEqual(['assistant', 'apps', 'agents', 'routines'])
    expect(more()).toContain('rules')
    for (const s of SETTINGS_SECTIONS) expect(sectionLine(owner, s)).toBe(s.description(owner))
    for (const view of ['import', 'ask', 'rules', 'workspace-activity'] as const) expect(routeOffered(view)).toBe(true)
    expect(localStorage.getItem('opentodo.unavailable')).toBeNull()
  })
})

describe('a server without the parts', () => {
  beforeEach(() => setUnavailable([...PARTS]))

  it('keeps what works and drops the sections with nothing left', () => {
    expect(pagesOf(owner)).toEqual({
      account: ['profile', 'security', 'language'], appearance: ['theme', 'layout'], general: ['start', 'priorities', 'tasks', 'keyboard'],
      features: ['all', 'focus', 'notes'], notifications: ['reminders'], capture: ['quick-add', 'voice', 'browser'],
      workspaces: [], ai: ['agents'], integrations: ['app-links'], data: [], about: [],
    })
  })

  it('describes a section by the pages it still has', () => {
    const line = (id: string) => sectionLine(member, SETTINGS_SECTIONS.find((s) => s.id === id)!)
    expect(line('ai')).toBe('Agent accounts')
    expect(line('notifications')).toBe('Reminders')
    expect(line('data')).toBe('Export, Sync and Projects')
    expect(line('workspaces')).toBe('General, Features and Members')
  })

  it('names no part that is missing', () => {
    const label = () => visiblePages(member, SETTINGS_SECTIONS.find((s) => s.id === 'capture')!).find((p) => p.id === 'browser')!.label
    expect(label()).toBe('Bookmarklet')
    setUnavailable([])
    expect(label()).toBe('Bookmarklet and extension')
  })

  it('finds no hidden setting by search, and finds the moved one', () => {
    const cards = visibleEntries(owner).map((e) => `${e.section}/${e.page ?? ''}/${e.cardId}`)
    for (const card of ['e2ee', 'password', 'mfa', 'tokens', 'webhooks', 'backups', 'users', 'notification-channels', 'email-inbox', 'invitations']) {
      expect(cards.filter((c) => c.endsWith(`/${card}`)), card).toEqual([])
    }
    expect(cards).toContain('notifications/reminders/app-badge')
    expect(searchSettingsRanked('import', member).map((h) => h.entry.cardId)).not.toContain('data')
  })

  it('opens the only page of a section directly, at its own address', async () => {
    const r = await open('/settings/ai')
    expect(location.pathname).toBe('/settings/ai/agents')
    await r.unmount()
    const direct = await open('/settings/ai/agents')
    expect(location.pathname).toBe('/settings/ai/agents')
    expect(direct.container.querySelector('[data-settings-page]')?.getAttribute('data-settings-page')).toBe('agents')
    await direct.unmount()
  })

  it.each([
    ['/settings/ai/assistant', '/settings/ai/agents'],
    ['/settings/integrations/webhooks', '/settings/integrations/app-links'],
    ['/settings/notifications/push', '/settings/notifications/reminders'],
    ['/settings/server/backups', '/settings/account'],
    ['/settings/people', '/settings/account'],
  ])('sends %s to a page that is there', async (from, to) => {
    const r = await open(from, owner)
    await waitFor(() => location.pathname === to, `${to}, not ${location.pathname}`)
    await r.unmount()
  })

  it('calls the one sign-out of this edition Sign out, on the page and in the search', async () => {
    const r = await open('/settings/account/security')
    await waitFor(() => !!r.container.querySelector('#session-heading'), 'the session card')
    expect(r.container.textContent).toContain('Sign out')
    expect(r.container.textContent).not.toContain('Sign out here')
    expect(searchSettingsRanked('sign out', member).map((h) => h.entry.label)).toContain('Sign out')
    expect(searchSettingsRanked('sign out', member).map((h) => h.entry.label)).not.toContain('Sign out here')
    await r.unmount()
  })

  it('asks nothing it lacks on the security page and offers no encryption', async () => {
    const r = await open('/settings/account/security')
    await waitFor(() => !!r.container.querySelector('[data-testid="delete-account-panel"]'), 'the account cards')
    expect(r.container.querySelector('#e2ee-heading')).toBeNull()
    expect(requests().filter((url) => url !== '/api/v1/auth/status')).toEqual([])
    await r.unmount()
  })

  it('says what each sign-out ends when Access signs people in', async () => {
    const r = await open('/settings/account/security')
    await waitFor(() => !!r.container.querySelector('#sessions button'), 'the session card')
    const card = r.container.querySelector('#sessions')!
    expect(card.textContent).toMatch(/Other devices and apps are signed out too/)
    expect(card.textContent).toMatch(/Copies of your tasks on other devices stay there/)
    const [here, everywhere] = [...card.querySelectorAll('button')].slice(-2)
    for (const [button, says] of [[here, /other devices, and other apps behind the same sign-in, are signed out too/], [everywhere, /copies of your tasks on your other devices stay there/i]] as const) {
      await click(button)
      const dialog = document.querySelector('[role=dialog], [role=alertdialog]')!
      expect(dialog.textContent).toMatch(says)
      expect(dialog.textContent).not.toMatch(/API token|app password|remembered browser|remove their copy/)
      await click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!)
    }
    expect(card.textContent).not.toMatch(/API token|app password/)
    expect(visibleEntries(member).filter((e) => e.cardId === 'session').map((e) => e.description).join()).not.toMatch(/API token/)
    await r.unmount()
  })

  it('leaves encryption to an account that has a key record', async () => {
    setUnavailable(PARTS.filter((p) => p !== 'encryption'))
    const r = await open('/settings/account/security')
    await waitFor(() => !!r.container.querySelector('#e2ee-heading'), 'the encryption card')
    expect(visibleEntries(member).map((e) => e.cardId)).toContain('e2ee')
    await r.unmount()
  })

  it('has no routines, import or assistant in the sidebar, the palette and the addresses', () => {
    expect(more()).not.toContain('rules')
    expect(more()).not.toContain('features')
    const ids = commands({
      route: { view: 'today' }, user: member, today: '2026-11-24', list: null, task: null, filterQuery: null, query: 'describe', vimEnabled: false,
      showShortcuts: () => {}, focusQuickAdd: () => false, note: null, habits: true, dailyNotes: true, missedBlocks: 0,
      features: (id: FeatureId | null | undefined) => !id || featureOn(undefined, id),
    } as unknown as PaletteContext).map((c) => c.id)
    expect(ids).toContain('go:today')
    expect(ids.filter((id) => /routine|rules|import|go:ask|describe/.test(id))).toEqual([])
    expect(offeredRoute({ view: 'import' })).toEqual({ view: 'settings', section: 'data' })
    expect(offeredRoute({ view: 'rules' })).toEqual({ view: 'inbox' })
    expect(offeredRoute({ view: 'today' })).toEqual({ view: 'today' })
  })

  it('does not ask for notifications', async () => {
    await refreshNotifications()
    expect(requests()).toEqual([])
  })

  it('keeps the last answer for a start without one', async () => {
    setUnavailable(undefined)
    expect(isAvailable('push')).toBe(false)
    vi.resetModules()
    expect((await import('../lib/unavailable')).isAvailable('push')).toBe(false)
  })
})
