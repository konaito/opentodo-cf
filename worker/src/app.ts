import { Hono } from 'hono';
import type { Env } from './types.ts';
import { type AuthContextVars, registerAuthRoutes, resolveAccessCaller } from './auth.ts';
import { registerSyncRoutes } from './routes/sync.ts';
import { registerAttachmentRoutes } from './routes/attachments.ts';
import { registerWorkspaceRoutes } from './routes/workspaces.ts';
import { registerSharingRoutes } from './routes/sharing.ts';
import { registerCompatRoutes } from './routes/compat.ts';
import { registerObservationRoutes } from './routes/observation.ts';
import { registerAgentRoutes } from './routes/agents.ts';
import { registerAgentAccessRoutes } from './routes/agentAccess.ts';
import { registerCollectionRoutes } from './routes/collections.ts';
import { securityHeadersMiddleware } from './ratelimit.ts';
import { apiError } from './utils.ts';

const DEFAULT_SOURCE_URL = 'https://github.com/konaito/opentodo-cf';

export const app = new Hono<{ Bindings: Env; Variables: AuthContextVars }>();

app.use('*', securityHeadersMiddleware);

app.get('/healthz', async (c) => {
  if (c.env.CF_ACCESS_AUD) {
    const caller = await resolveAccessCaller(c.req.raw, c.env);
    if (!caller) return apiError(c, 401, 'unauthorized', 'Cloudflare Access authentication required');
  }
  return c.text('ok\n');
});
app.get('/__void/ready', async (c) => {
  if (c.env.CF_ACCESS_AUD) {
    const caller = await resolveAccessCaller(c.req.raw, c.env);
    if (!caller) return apiError(c, 401, 'unauthorized', 'Cloudflare Access authentication required');
  }
  return c.json({ ready: true, versionId: c.env.VERSION?.id ?? null }, 200, { 'Cache-Control': 'no-store' });
});
app.get('/api/v1/health', async (c) => {
  if (c.env.CF_ACCESS_AUD) {
    const caller = await resolveAccessCaller(c.req.raw, c.env);
    if (!caller) return apiError(c, 401, 'unauthorized', 'Cloudflare Access authentication required');
  }
  return c.json({
    status: 'ok',
    app_sign_in: false,
    app_sso: false,
    version: '1.24.0-cf',
  });
});

app.get('/api/v1/source', (c) => c.redirect(c.env.SOURCE_URL ?? DEFAULT_SOURCE_URL, 302));

registerAuthRoutes(app);
registerSyncRoutes(app);
registerAttachmentRoutes(app);
registerWorkspaceRoutes(app);
registerSharingRoutes(app);
registerCompatRoutes(app);
registerObservationRoutes(app);
registerAgentRoutes(app);
registerAgentAccessRoutes(app);
// Generic /:collection routes MUST come after explicit /api/v1/* endpoints.
registerCollectionRoutes(app);

app.all('/api/*', (c) => apiError(c, 404, 'not_found', 'endpoint not implemented in Cloudflare Workers edition'));

app.onError((err, c) => {
  console.error('Unhandled worker error:', err);
  return apiError(c, 500, 'internal', 'internal server error');
});
