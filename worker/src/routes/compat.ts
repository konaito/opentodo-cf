import { Hono } from 'hono';
import type { Env } from '../types.ts';
import type { AuthContextVars } from '../auth.ts';
import { requireAuth } from '../auth.ts';

/**
 * Lightweight Phase-1 stubs for optional server-side modules (Passkeys, 2FA,
 * Email Digests, Webhooks, CalDAV, Assistant, Backups, Routines). Returning clean
 * empty/disabled payloads lets existing UI panels render cleanly without 404 errors.
 */
export function registerCompatRoutes(app: Hono<{ Bindings: Env; Variables: AuthContextVars }>): void {
  app.get('/api/v1/me/apps', requireAuth, (c) => c.json({ apps: [] }));
  app.get('/api/v1/tokens', requireAuth, (c) => c.json({ tokens: [] }));
  app.get('/api/v1/me/connected-apps', requireAuth, (c) => c.json({ apps: [] }));
  app.get('/api/v1/me/activity', requireAuth, (c) => c.json({ events: [] }));
  app.get('/api/v1/me/email-digest', requireAuth, (c) => c.json({ enabled: false }));
  app.get('/api/v1/me/rules', requireAuth, (c) => c.json({ enabled: false, paused: false, rules: [] }));
  app.get('/api/v1/me/rules/runs', requireAuth, (c) => c.json({ runs: [] }));
  app.get('/api/v1/me/rules/proposals', requireAuth, (c) => c.json({ proposals: [] }));
  app.get('/api/v1/me/agent-access', requireAuth, (c) => c.json({ enabled: false, allow_writes: false }));
  app.get('/api/v1/me/assistant', requireAuth, (c) => c.json({ available: false, enabled: false }));
  app.get('/api/v1/passkeys', requireAuth, (c) => c.json({ passkeys: [] }));
  app.get('/api/v1/mfa/status', requireAuth, (c) => c.json({ enabled: false, required: false }));
  app.get('/api/v1/push/status', requireAuth, (c) => c.json({ enabled: false }));
  app.get('/api/v1/maps/config', requireAuth, (c) => c.json({ enabled: false }));
  app.get('/api/v1/calendars', requireAuth, (c) => c.json({ feeds: [] }));
  app.get('/api/v1/calsync/connections', requireAuth, (c) => c.json({ connections: [] }));
  app.get('/api/v1/webhooks', requireAuth, (c) => c.json({ webhooks: [] }));
  app.get('/api/v1/issues/connections', requireAuth, (c) => c.json({ connections: [] }));
  app.get('/api/v1/app-links', requireAuth, (c) => c.json({ links: [] }));
  app.get('/api/v1/hosted', requireAuth, (c) =>
    c.json({
      enabled: false,
      serverless: true,
    }),
  );
}
