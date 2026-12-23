import { Hono } from 'hono';
import type { Env } from '../types.ts';
import type { AuthContextVars } from '../auth.ts';
import { requireAuth } from '../auth.ts';
import { agentNames } from '../agents/store.ts';
import type { ChangeSet } from '../do/scopeStorage.ts';
import { apiError, randomId, readJsonBody } from '../utils.ts';
import { createSyncOpsForCreate, SyncCoordinator } from '../sync/coordinator.ts';
import { AGENT_DEVICE_PREFIX, PLURAL_TO_ENTITY, SERVER_DEVICE } from '../sync/schema.ts';
import { listUserWorkspaces } from '../directory.ts';

const LABEL_PALETTE = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899'];

async function nameAgents(db: D1Database, changeSets: ChangeSet[]): Promise<(ChangeSet & { device_label?: string })[]> {
  const idOf = ({ device }: ChangeSet) => (device.startsWith(AGENT_DEVICE_PREFIX) ? device.slice(AGENT_DEVICE_PREFIX.length) : null);
  const names = await agentNames(db, [...new Set(changeSets.map(idOf).filter((id) => id !== null))]);
  return changeSets.map((set) => {
    const name = names.get(idOf(set) ?? '');
    return name ? { ...set, device_label: `AI (${name})` } : set;
  });
}

export function registerCollectionRoutes(app: Hono<{ Bindings: Env; Variables: AuthContextVars }>): void {
  const coordinator = (env: Env) => new SyncCoordinator(env);

  // History & purge routes for tasks, projects, notes
  for (const [plural, entity] of [
    ['tasks', 'task'],
    ['projects', 'project'],
    ['notes', 'note'],
  ] as const) {
    app.get(`/api/v1/${plural}/:id/history`, requireAuth, async (c) => {
      const user = c.get('user')!;
      const before = Number(c.req.query('before') || '0');
      const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') || '200')));
      const res = await coordinator(c.env).history(user.id, entity, c.req.param('id'), before, limit);
      if (!res) return apiError(c, 404, 'not_found', 'not found');
      return c.json({ ...res, changeSets: await nameAgents(c.env.DB, res.changeSets) });
    });

    app.delete(`/api/v1/${plural}/:id/purge`, requireAuth, async (c) => {
      const user = c.get('user')!;
      const res = await coordinator(c.env).purgeEntity(user.id, entity, c.req.param('id'));
      if (!res.ok) {
        if (res.code === 'not_found') return apiError(c, 404, 'not_found', 'not found');
        if (res.code === 'not_deleted') return apiError(c, 409, 'not_deleted', 'only deleted items can be purged');
        return apiError(c, 403, 'forbidden', 'not allowed to purge this item');
      }
      return c.body(null, 204);
    });
  }

  app.post('/api/v1/trash/purge', requireAuth, async (c) => {
    const user = c.get('user')!;
    const purged = await coordinator(c.env).emptyTrash(user.id);
    return c.json({ purged });
  });

  app.get('/api/v1/export', requireAuth, async (c) => {
    const user = c.get('user')!;
    const sync = coordinator(c.env);
    const entities = await sync.exportAllEntities(user.id);
    const workspaces = await listUserWorkspaces(c.env.DB, user.id);
    const encRow = await c.env.DB.prepare(`SELECT record_json FROM encryption_keys WHERE user_id = ?1`)
      .bind(user.id)
      .first<{ record_json: string }>();

    const payload: Record<string, unknown> = {
      format: 'opentodo-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      userId: user.id,
      comments: [],
      attachments: [],
      time_entries: [],
      habit_tallies: [],
      places: [],
      themes: [],
      user_prefs: [],
      review: [],
      resurface: [],
      project_prefs: [],
      forms: [],
      ...entities,
      workspaces,
      encryption: encRow ? JSON.parse(encRow.record_json) : null,
    };

    c.header('Content-Type', 'application/json; charset=utf-8');
    c.header('Content-Disposition', 'attachment; filename="opentodo-export.json"');
    return c.body(JSON.stringify(payload, null, 2) + '\n');
  });

  // Generic REST collections matching OpenTodo collections.go
  app.get('/api/v1/:collection', requireAuth, async (c) => {
    const col = c.req.param('collection');
    const entity = PLURAL_TO_ENTITY[col];
    if (!entity) return apiError(c, 404, 'not_found', 'unknown collection');

    const user = c.get('user')!;
    const includeDeleted = c.req.query('include_deleted') === 'true';
    const projectId = c.req.query('project_id');
    const match = projectId ? { field: 'project_id', values: [JSON.stringify(projectId)] } : undefined;
    const list = await coordinator(c.env).listEntities(user.id, entity, includeDeleted, match);
    return c.json({ [col]: list });
  });

  app.get('/api/v1/:collection/:id', requireAuth, async (c) => {
    const col = c.req.param('collection');
    const entity = PLURAL_TO_ENTITY[col];
    if (!entity) return apiError(c, 404, 'not_found', 'unknown collection');

    const user = c.get('user')!;
    const found = await coordinator(c.env).getEntity(user.id, entity, c.req.param('id'));
    if (!found || (found.doc.deleted_at !== undefined && found.doc.deleted_at !== null)) {
      return apiError(c, 404, 'not_found', 'not found');
    }
    return c.json(found.doc);
  });

  app.post('/api/v1/:collection', requireAuth, async (c) => {
    const col = c.req.param('collection');
    const entity = PLURAL_TO_ENTITY[col];
    if (!entity) return apiError(c, 404, 'not_found', 'unknown collection');

    const user = c.get('user')!;
    const body = await readJsonBody<Record<string, unknown>>(c.req.raw, 512 * 1024);
    if (!body) return apiError(c, 400, 'invalid_input', 'invalid JSON body');

    const now = Date.now();
    const id = randomId(entity.slice(0, 3));
    const fields: Record<string, unknown> = { ...body };
    if (fields.created_at === undefined) fields.created_at = now;
    if (fields.position === undefined && entity !== 'reminder') fields.position = now;
    if (entity === 'task' && fields.priority === undefined) fields.priority = 4;
    if (entity === 'label') {
      if (fields.name === undefined) fields.name = '';
      if (typeof fields.name === 'string' && !fields.name.trim()) {
        return apiError(c, 400, 'invalid_input', 'label.name must not be empty');
      }
      if (fields.color === undefined) fields.color = LABEL_PALETTE[now % LABEL_PALETTE.length];
    }
    delete fields.id;

    const ops = createSyncOpsForCreate(entity, id, fields, now);
    const res = await coordinator(c.env).applyStrict(user.id, ops);
    if (!res.ok) {
      const status = res.reason === 'forbidden' ? 403 : 400;
      return apiError(c, status, res.reason, res.detail || res.reason);
    }

    const created = await coordinator(c.env).getEntity(user.id, entity, id);
    return c.json(created?.doc ?? { id, ...fields }, 201);
  });

  app.patch('/api/v1/:collection/:id', requireAuth, async (c) => {
    const col = c.req.param('collection');
    const entity = PLURAL_TO_ENTITY[col];
    if (!entity) return apiError(c, 404, 'not_found', 'unknown collection');

    const user = c.get('user')!;
    const id = c.req.param('id');
    const existing = await coordinator(c.env).getEntity(user.id, entity, id);
    if (!existing) return apiError(c, 404, 'not_found', 'not found');

    const body = await readJsonBody<Record<string, unknown>>(c.req.raw, 512 * 1024);
    if (!body) return apiError(c, 400, 'invalid_input', 'invalid JSON body');

    const ts = Date.now();
    const fields = { ...body };
    delete fields.id;
    const ops = createSyncOpsForCreate(entity, id, fields, ts);
    const res = await coordinator(c.env).applyStrict(user.id, ops);
    if (!res.ok) {
      const status = res.reason === 'forbidden' ? 403 : 400;
      return apiError(c, status, res.reason, res.detail || res.reason);
    }

    const updated = await coordinator(c.env).getEntity(user.id, entity, id);
    return c.json(updated?.doc ?? { id });
  });

  app.delete('/api/v1/:collection/:id', requireAuth, async (c) => {
    const col = c.req.param('collection');
    const entity = PLURAL_TO_ENTITY[col];
    if (!entity) return apiError(c, 404, 'not_found', 'unknown collection');

    const user = c.get('user')!;
    const id = c.req.param('id');
    const existing = await coordinator(c.env).getEntity(user.id, entity, id);
    if (!existing || (existing.doc.deleted_at !== undefined && existing.doc.deleted_at !== null)) {
      return apiError(c, 404, 'not_found', 'not found');
    }

    const ts = Date.now();
    const res = await coordinator(c.env).applyStrict(user.id, [
      { id: randomId('op'), entity, entityId: id, field: 'deleted_at', value: ts, ts, device: SERVER_DEVICE },
    ]);
    if (!res.ok) {
      return apiError(c, res.reason === 'forbidden' ? 403 : 400, res.reason, res.detail || res.reason);
    }
    return c.body(null, 204);
  });
}
