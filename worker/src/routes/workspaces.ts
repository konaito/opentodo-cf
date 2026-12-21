import { Hono } from 'hono';
import type { Env, WorkspaceRole } from '../types.ts';
import type { AuthContextVars } from '../auth.ts';
import { requireAuth } from '../auth.ts';
import { ensureDefaultWorkspace, listUserWorkspaces } from '../directory.ts';
import { apiError, normalizeEmail, randomId, readJsonBody } from '../utils.ts';

export function registerWorkspaceRoutes(app: Hono<{ Bindings: Env; Variables: AuthContextVars }>): void {
  app.get('/api/v1/workspaces', requireAuth, async (c) => {
    const user = c.get('user')!;
    await ensureDefaultWorkspace(c.env.DB, user.id, user.name, Date.now());
    const workspaces = await listUserWorkspaces(c.env.DB, user.id);
    return c.json({ workspaces });
  });

  app.get('/api/v1/workspaces/:id', requireAuth, async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const all = await listUserWorkspaces(c.env.DB, user.id);
    const ws = all.find((w) => w.id === id);
    if (!ws) return apiError(c, 404, 'not_found', 'workspace not found');
    return c.json(ws);
  });

  app.post('/api/v1/workspaces', requireAuth, async (c) => {
    const user = c.get('user')!;
    const body = await readJsonBody<{ name?: unknown; icon?: unknown; color?: unknown; features?: unknown }>(c.req.raw, 32 * 1024);
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : '';
    if (!name) return apiError(c, 400, 'invalid_input', 'workspace name is required');

    const count = await c.env.DB
      .prepare(`SELECT COUNT(*) AS cnt FROM workspaces WHERE owner_id = ?1 AND kind = 'created' AND deleted_at IS NULL`)
      .bind(user.id)
      .first<{ cnt: number }>();
    if ((count?.cnt ?? 0) >= 20) {
      return apiError(c, 403, 'limit_workspaces', 'maximum workspaces limit reached');
    }

    const wsId = randomId('ws', 14);
    const icon = typeof body?.icon === 'string' ? body.icon.slice(0, 32) : '';
    const color = typeof body?.color === 'string' ? body.color.slice(0, 32) : '';
    const featuresJson = body?.features && typeof body.features === 'object' ? JSON.stringify(body.features) : '{}';
    const now = Date.now();

    await c.env.DB.batch([
      c.env.DB
        .prepare(
          `INSERT INTO workspaces(id, kind, owner_id, name, icon, color, features_json, created_at)
           VALUES (?1, 'created', ?2, ?3, ?4, ?5, ?6, ?7)`,
        )
        .bind(wsId, user.id, name, icon, color, featuresJson, now),
      c.env.DB
        .prepare(
          `INSERT INTO workspace_members(workspace_id, user_id, role, added_by, created_at)
           VALUES (?1, ?2, 'owner', ?2, ?3)`,
        )
        .bind(wsId, user.id, now),
    ]);

    const all = await listUserWorkspaces(c.env.DB, user.id);
    const created = all.find((w) => w.id === wsId);
    return c.json(created, 201);
  });

  app.patch('/api/v1/workspaces/:id', requireAuth, async (c) => {
    const user = c.get('user')!;
    const wsId = c.req.param('id');
    const roleRow = await c.env.DB
      .prepare(
        `SELECT wm.role, w.kind, w.name, w.icon, w.color, w.features_json
         FROM workspace_members wm
         JOIN workspaces w ON w.id = wm.workspace_id
         WHERE wm.workspace_id = ?1 AND wm.user_id = ?2 AND w.deleted_at IS NULL`,
      )
      .bind(wsId, user.id)
      .first<{ role: WorkspaceRole; kind: string; name: string; icon: string; color: string; features_json: string }>();
    if (!roleRow) return apiError(c, 404, 'not_found', 'workspace not found');
    if (roleRow.role !== 'owner' && roleRow.role !== 'admin') {
      return apiError(c, 403, 'forbidden', 'only owners and admins can edit a workspace');
    }

    const body = await readJsonBody<{ name?: unknown; icon?: unknown; color?: unknown; features?: unknown }>(c.req.raw, 32 * 1024);
    if (!body) return apiError(c, 400, 'invalid_input', 'invalid JSON body');

    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : roleRow.name;
    const icon = typeof body.icon === 'string' ? body.icon.slice(0, 32) : roleRow.icon;
    const color = typeof body.color === 'string' ? body.color.slice(0, 32) : roleRow.color;
    let features = JSON.parse(roleRow.features_json || '{}') as Record<string, boolean>;
    if (body.features && typeof body.features === 'object' && !Array.isArray(body.features)) {
      for (const [k, v] of Object.entries(body.features as Record<string, unknown>)) {
        if (v === false) features[k] = false;
        else if (v === true) delete features[k];
      }
    }

    await c.env.DB
      .prepare(`UPDATE workspaces SET name = ?1, icon = ?2, color = ?3, features_json = ?4 WHERE id = ?5`)
      .bind(name, icon, color, JSON.stringify(features), wsId)
      .run();

    const all = await listUserWorkspaces(c.env.DB, user.id);
    return c.json(all.find((w) => w.id === wsId));
  });

  app.delete('/api/v1/workspaces/:id', requireAuth, async (c) => {
    const user = c.get('user')!;
    const wsId = c.req.param('id');
    const row = await c.env.DB
      .prepare(`SELECT kind, owner_id FROM workspaces WHERE id = ?1 AND deleted_at IS NULL`)
      .bind(wsId)
      .first<{ kind: string; owner_id: string }>();
    if (!row) return apiError(c, 404, 'not_found', 'workspace not found');
    if (row.kind === 'default') return apiError(c, 409, 'default_workspace', 'the default workspace cannot be deleted');
    if (row.owner_id !== user.id) return apiError(c, 403, 'forbidden', 'only the workspace owner can delete it');

    await c.env.DB.prepare(`UPDATE workspaces SET deleted_at = ?1 WHERE id = ?2`).bind(Date.now(), wsId).run();
    return c.body(null, 204);
  });

  app.post('/api/v1/workspaces/:id/members', requireAuth, async (c) => {
    const user = c.get('user')!;
    const wsId = c.req.param('id');
    const row = await c.env.DB
      .prepare(
        `SELECT wm.role, w.kind FROM workspace_members wm
         JOIN workspaces w ON w.id = wm.workspace_id
         WHERE wm.workspace_id = ?1 AND wm.user_id = ?2 AND w.deleted_at IS NULL`,
      )
      .bind(wsId, user.id)
      .first<{ role: WorkspaceRole; kind: string }>();
    if (!row) return apiError(c, 404, 'not_found', 'workspace not found');
    if (row.kind === 'default') return apiError(c, 409, 'default_workspace', 'cannot add members to a personal default workspace');
    if (row.role !== 'owner' && row.role !== 'admin') return apiError(c, 403, 'forbidden', 'forbidden');

    const body = await readJsonBody<{ email?: unknown; role?: unknown }>(c.req.raw, 16 * 1024);
    const email = typeof body?.email === 'string' ? normalizeEmail(body.email) : '';
    const role: WorkspaceRole = body?.role === 'admin' ? 'admin' : 'member';
    if (!email) return apiError(c, 400, 'invalid_input', 'email is required');
    if (role === 'admin' && row.role !== 'owner') return apiError(c, 403, 'forbidden', 'only owners can add admins');

    const target = await c.env.DB
      .prepare(`SELECT id FROM users WHERE email = ?1 AND status = 'active'`)
      .bind(email)
      .first<{ id: string }>();
    if (!target) return apiError(c, 404, 'user_not_found', 'no account with this email');

    const exists = await c.env.DB
      .prepare(`SELECT 1 FROM workspace_members WHERE workspace_id = ?1 AND user_id = ?2`)
      .bind(wsId, target.id)
      .first();
    if (exists) return apiError(c, 409, 'already_member', 'already a member of this workspace');

    await c.env.DB
      .prepare(`INSERT INTO workspace_members(workspace_id, user_id, role, added_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5)`)
      .bind(wsId, target.id, role, user.id, Date.now())
      .run();

    const all = await listUserWorkspaces(c.env.DB, user.id);
    return c.json(all.find((w) => w.id === wsId), 201);
  });

  app.delete('/api/v1/workspaces/:id/members/:userId', requireAuth, async (c) => {
    const user = c.get('user')!;
    const wsId = c.req.param('id');
    const targetId = c.req.param('userId');
    const actor = await c.env.DB
      .prepare(`SELECT role FROM workspace_members WHERE workspace_id = ?1 AND user_id = ?2`)
      .bind(wsId, user.id)
      .first<{ role: WorkspaceRole }>();
    if (!actor) return apiError(c, 404, 'not_found', 'workspace not found');

    const target = await c.env.DB
      .prepare(`SELECT role FROM workspace_members WHERE workspace_id = ?1 AND user_id = ?2`)
      .bind(wsId, targetId)
      .first<{ role: WorkspaceRole }>();
    if (!target) return apiError(c, 404, 'not_found', 'member not found');
    if (target.role === 'owner') return apiError(c, 409, 'owner_must_transfer', 'transfer ownership before leaving');
    if (targetId !== user.id && actor.role !== 'owner' && !(actor.role === 'admin' && target.role === 'member')) {
      return apiError(c, 403, 'forbidden', 'forbidden');
    }

    await c.env.DB.prepare(`DELETE FROM workspace_members WHERE workspace_id = ?1 AND user_id = ?2`).bind(wsId, targetId).run();
    return c.body(null, 204);
  });

  app.patch('/api/v1/workspaces/:id/members/:userId', requireAuth, async (c) => {
    const user = c.get('user')!;
    const wsId = c.req.param('id');
    const targetId = c.req.param('userId');
    const actor = await c.env.DB
      .prepare(`SELECT role FROM workspace_members WHERE workspace_id = ?1 AND user_id = ?2`)
      .bind(wsId, user.id)
      .first<{ role: WorkspaceRole }>();
    if (!actor || actor.role !== 'owner') return apiError(c, 403, 'forbidden', 'only workspace owner can change roles');

    const body = await readJsonBody<{ role?: unknown }>(c.req.raw, 8 * 1024);
    const nextRole: WorkspaceRole = body?.role === 'admin' ? 'admin' : body?.role === 'member' ? 'member' : 'member';
    if (targetId === user.id) return apiError(c, 400, 'invalid_input', 'use transfer to change owner');

    await c.env.DB
      .prepare(`UPDATE workspace_members SET role = ?1 WHERE workspace_id = ?2 AND user_id = ?3`)
      .bind(nextRole, wsId, targetId)
      .run();
    const all = await listUserWorkspaces(c.env.DB, user.id);
    return c.json(all.find((w) => w.id === wsId));
  });

  app.post('/api/v1/workspaces/:id/leave', requireAuth, async (c) => {
    const user = c.get('user')!;
    const wsId = c.req.param('id');
    const self = await c.env.DB
      .prepare(`SELECT role FROM workspace_members WHERE workspace_id = ?1 AND user_id = ?2`)
      .bind(wsId, user.id)
      .first<{ role: WorkspaceRole }>();
    if (!self) return apiError(c, 404, 'not_found', 'workspace not found');
    if (self.role === 'owner') return apiError(c, 409, 'owner_must_transfer', 'transfer ownership before leaving');
    await c.env.DB.prepare(`DELETE FROM workspace_members WHERE workspace_id = ?1 AND user_id = ?2`).bind(wsId, user.id).run();
    return c.body(null, 204);
  });

  app.post('/api/v1/workspaces/:id/transfer', requireAuth, async (c) => {
    const user = c.get('user')!;
    const wsId = c.req.param('id');
    const ws = await c.env.DB
      .prepare(`SELECT owner_id, kind FROM workspaces WHERE id = ?1 AND deleted_at IS NULL`)
      .bind(wsId)
      .first<{ owner_id: string; kind: string }>();
    if (!ws) return apiError(c, 404, 'not_found', 'workspace not found');
    if (ws.kind === 'default' || ws.owner_id !== user.id) return apiError(c, 403, 'forbidden', 'forbidden');

    const body = await readJsonBody<{ userId?: unknown }>(c.req.raw, 8 * 1024);
    const nextOwner = typeof body?.userId === 'string' ? body.userId : '';
    const isMember = await c.env.DB
      .prepare(`SELECT 1 FROM workspace_members WHERE workspace_id = ?1 AND user_id = ?2`)
      .bind(wsId, nextOwner)
      .first();
    if (!nextOwner || nextOwner === user.id || !isMember) return apiError(c, 400, 'invalid_input', 'target must be a workspace member');

    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE workspaces SET owner_id = ?1 WHERE id = ?2`).bind(nextOwner, wsId),
      c.env.DB.prepare(`UPDATE workspace_members SET role = 'admin' WHERE workspace_id = ?1 AND user_id = ?2`).bind(wsId, user.id),
      c.env.DB.prepare(`UPDATE workspace_members SET role = 'owner' WHERE workspace_id = ?1 AND user_id = ?2`).bind(wsId, nextOwner),
    ]);
    const all = await listUserWorkspaces(c.env.DB, user.id);
    return c.json(all.find((w) => w.id === wsId));
  });
}
