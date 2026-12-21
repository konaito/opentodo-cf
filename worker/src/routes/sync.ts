import { Hono } from 'hono';
import type { Env, WireOp } from '../types.ts';
import type { AuthContextVars } from '../auth.ts';
import { requireAuth } from '../auth.ts';
import { apiError, readJsonBody } from '../utils.ts';
import { listProjectMembershipsForSync, listUserWorkspaces } from '../directory.ts';
import { SyncCoordinator } from '../sync/coordinator.ts';
import { MAX_OPS_PER_REQUEST, TRASH_RETENTION_DAYS } from '../sync/schema.ts';

export function registerSyncRoutes(app: Hono<{ Bindings: Env; Variables: AuthContextVars }>): void {
  app.post('/api/v1/sync', requireAuth, async (c) => {
    const user = c.get('user')!;
    const body = await readJsonBody<{
      device?: unknown;
      cursor?: unknown;
      ops?: unknown;
      features?: unknown;
      backfillAck?: unknown;
    }>(c.req.raw, 4 * 1024 * 1024);
    if (!body) return apiError(c, 400, 'invalid_input', 'invalid JSON body');

    const device = typeof body.device === 'string' ? body.device.trim() : '';
    if (!device) return apiError(c, 400, 'bad_request', 'device is required');

    const cursor = typeof body.cursor === 'number' && Number.isInteger(body.cursor) && body.cursor >= 0 ? body.cursor : 0;
    const ops = Array.isArray(body.ops) ? (body.ops as WireOp[]) : [];
    if (ops.length > MAX_OPS_PER_REQUEST) {
      return apiError(c, 400, 'invalid_input', `at most ${MAX_OPS_PER_REQUEST} ops per request`);
    }

    const features = new Set(Array.isArray(body.features) ? body.features.filter((f): f is string => typeof f === 'string') : []);
    const coordinator = new SyncCoordinator(c.env);

    const res = await coordinator.syncAndPull(user.id, {
      device,
      cursor,
      ops,
      refuseSkew: features.has('clock_skew'),
      confirmBackfill: features.has('backfill_ack'),
      backfillAck: typeof body.backfillAck === 'number' ? body.backfillAck : 0,
      latestDocs: features.has('latest_docs'),
      pushOnly: features.has('push_only'),
    });

    const [memberships, workspaces] = await Promise.all([
      listProjectMembershipsForSync(c.env.DB, user.id),
      listUserWorkspaces(c.env.DB, user.id),
    ]);

    return c.json({
      applied: res.applied,
      duplicates: res.duplicates,
      ops: res.ops,
      cursor: res.cursor,
      hasMore: res.hasMore,
      serverTime: res.serverTime,
      generation: res.generation,
      rejected: res.rejected,
      memberships,
      workspaces,
      purged: res.purged,
      trashRetentionDays: TRASH_RETENTION_DAYS,
      ...(res.backfillSeq ? { backfillSeq: res.backfillSeq } : {}),
    });
  });

  // Live SSE is omitted in serverless Workers to allow zero-cost DO hibernation;
  // OpenTodo web client automatically falls back to immediate push + 30 s polling on 204.
  app.get('/api/v1/sync/events', requireAuth, (c) => {
    const device = c.req.query('device');
    if (!device) return apiError(c, 400, 'bad_request', 'device is required');
    return c.body(null, 204);
  });
}
