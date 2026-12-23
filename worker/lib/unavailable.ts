export const UNAVAILABLE = {
  'account-activity': ['/api/v1/me/activity'],
  'activity-history': ['/api/v1/activity', '/api/v1/tasks/:id/activity', '/api/v1/projects/:id/activity'],
  'ai-apps': ['/api/v1/settings/mcp/*', '/api/v1/me/mcp-consent', '/api/v1/me/agent-access'],
  'api-tokens': ['/api/v1/tokens/*'],
  assistant: ['/api/v1/assistant/*', '/api/v1/settings/assistant/*', '/api/v1/me/assistant/*'],
  avatar: ['/api/v1/me/avatar', '/api/v1/users/:id/avatar'],
  'calendar-connections': ['/api/v1/calendar-feeds/*', '/api/v1/calendar-sync/*', '/api/v1/settings/calendar-feeds', '/api/v1/settings/calendar-sync/*', '/api/v1/settings/caldav/*', '/api/v1/app-passwords/*'],
  'connected-apps': ['/api/v1/me/apps/*', '/api/v1/me/app-sign-in', '/api/v1/me/oauth-grants/*', '/oauth/authorize'],
  'email-digest': ['/api/v1/me/email-digest'],
  'email-inbox': ['/api/v1/email-inbox/*'],
  encryption: ['/api/v1/encryption/*'],
  'export-files': ['/api/v1/export?format=zip'],
  forms: ['/api/v1/settings/desks', '/api/v1/forms/*', '/api/v1/form-logos/*'],
  import: ['/api/v1/import/*'],
  issues: ['/api/v1/settings/issues', '/api/v1/issues/*'],
  'linked-accounts': ['/api/v1/me/identities/*'],
  maps: ['/api/v1/maps/*'],
  'member-invitations': ['/api/v1/me/member-invitations/*', '/api/v1/workspaces/:id/members', '/api/v1/workspaces/:id/member-invitations/:id', '/api/v1/projects/:id/member-invitations/:id'],
  'note-pages': ['/api/v1/notes/:id/page/*'],
  'note-presence': ['/api/v1/notes/:id/presence'],
  'notification-channels': ['/api/v1/settings/notification-channels', '/api/v1/notification-channels/*'],
  notifications: ['/api/v1/notifications/*'],
  passkeys: ['/api/v1/passkeys/*'],
  password: ['/api/v1/me/password'],
  'project-agent-access': ['/api/v1/projects/:id/agent-access'],
  'project-invites': ['/api/v1/projects/:id/invites/*'],
  'public-links': ['/api/v1/projects/:id/public-links/*'],
  push: ['/api/v1/push/*'],
  routines: ['/api/v1/me/rules/*', '/api/v1/rules/*'],
  'server-settings': [
    '/api/v1/backups/*', '/api/v1/export/archive', '/api/v1/audit/*', '/api/v1/settings/attachments', '/api/v1/settings/audit',
    '/api/v1/settings/automations', '/api/v1/settings/branding/*', '/api/v1/settings/maps', '/api/v1/settings/row-click',
    '/api/v1/settings/smtp/*', '/api/v1/settings/storage', '/api/v1/settings/stt/*', '/api/v1/settings/themes/*',
  ],
  'task-pages': ['/api/v1/task-pages', '/api/v1/tasks/:id/page/*'],
  'two-factor': ['/api/v1/mfa/*'],
  users: ['/api/v1/users/*', '/api/v1/invitations/*', '/api/v1/members/*', '/api/v1/settings/mfa', '/api/v1/settings/oidc/*', '/api/v1/settings/project-invites'],
  webhooks: ['/api/v1/settings/webhooks', '/api/v1/webhooks/*'],
  'workspace-activity': ['/api/v1/workspaces/:id/activity'],
  'workspace-groups': ['/api/v1/workspaces/:id/groups/*', '/api/v1/projects/:id/grants/*'],
  'workspace-invites': ['/api/v1/workspaces/:id/invites/*'],
} as const satisfies Record<string, readonly string[]>;

export const OUT_OF_REACH: Record<string, readonly string[]> = {
  'Access signs people in, so the sign-in screen never opens': ['/api/v1/auth/*', '/api/v1/password-resets/*', '/api/v1/me/email/*'],
  'The agents page of this edition replaces the one that asks these': ['/api/v1/agents/*', '/api/v1/settings/a2a'],
  'Only links that this edition never hands out lead here': ['/api/v1/pages/*', '/api/v1/public/*', '/api/v1/project-invites/*', '/api/v1/workspace-invites/*', '/api/v1/routine-emails/*'],
  'Asked only when auth/status names a demo, a speech service, a logo or themes, or when encryption is on': ['/api/v1/demo/*', '/api/v1/voice/transcribe', '/branding/logo-', '/api/v1/themes/instance', '/api/v1/relay/*'],
};

export function unavailableFor(account: { encrypted: boolean }): string[] {
  return Object.keys(UNAVAILABLE).filter((name) => !(name === 'encryption' && account.encrypted));
}
