import { createPersistedStore, jsonCodec } from './deviceStorage'

export const PARTS = [
  'account-activity', 'activity-history', 'ai-apps', 'api-tokens', 'assistant', 'avatar', 'calendar-connections', 'connected-apps',
  'email-digest', 'email-inbox', 'encryption', 'export-files', 'forms', 'import', 'issues', 'linked-accounts', 'maps',
  'member-invitations', 'note-pages', 'note-presence', 'notification-channels', 'notifications', 'passkeys', 'password',
  'project-agent-access', 'project-invites', 'public-links', 'push', 'routines', 'server-settings', 'task-pages', 'two-factor',
  'users', 'webhooks', 'workspace-activity', 'workspace-groups', 'workspace-invites',
] as const
export type Part = (typeof PARTS)[number]

const NONE: readonly string[] = []
const names = jsonCodec<readonly string[]>(NONE, (v) => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : null))
const store = createPersistedStore<readonly string[]>('unavailable', 'opentodo.unavailable', {
  parse: names.parse,
  serialize: (list) => (list.length ? names.serialize(list) : null),
})

export function setUnavailable(list: readonly string[] | undefined): void {
  if (list && list.join() !== store.get().join()) store.set(list)
}

export const isAvailable = (part: Part | null | undefined): boolean => !part || !store.get().includes(part)

export const useUnavailable = store.use
