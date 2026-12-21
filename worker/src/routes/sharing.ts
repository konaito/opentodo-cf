import { Hono } from 'hono';
import type { Env, ProjectRole } from '../types.ts';
import type { AuthContextVars } from '../auth.ts';
import { requireAuth } from '../auth.ts';
import { getProjectMemberUserIds, listProjectMembershipsForSync } from '../directory.ts';
import { getProjectScopeStub, getUserSyncStub } from '../sync/coordinator.ts';
import { canGrantRole, validMemberRole } from '../sync/schema.ts';
import { apiError, normalizeEmail, readJsonBody } from '../utils.ts';

export function registerSharingRoutes(app: Hono<{ Bindings: Env; Variables: AuthContextVars }>): void {
  async function loadProjectView(db: D1Database, actorId: string, projectId: string) {
    const shared = await db
      .prepare(`SELECT owner_id FROM project_scopes WHERE project_id = ?1`)
      .bind(projectId)
      .first<{ owner_id: string }>();

    if (!shared) {
      const ownProj = await getUserSyncStub(actorId).getEntity('project', projectId);
      if (!ownProj) return null;
      const u = await db.prepare(`SELECT name, email FROM users WHERE id = ?1`).bind(actorId).first<{ name: string; email: string }>();
      return {
        projectId,
        role: 'owner' as ProjectRole,
        ownerId: actorId,
        members: [{ userId: actorId, name: u?.name ?? '', email: u?.email ?? '', role: 'owner' as ProjectRole, via: [] }],
        grants: [],
      };
    }

    const all = await listProjectMembershipsForSync(db, actorId);
    return all.find((m) => m.projectId === projectId) ?? null;
  }

  app.get('/api/v1/projects/:id/members', requireAuth, async (c) => {
    const user = c.get('user')!;
    const pid = c.req.param('id');
    const view = await loadProjectView(c.env.DB, user.id, pid);
    if (!view) return apiError(c, 404, 'not_found', 'project not found');
    return c.json(view);
  });

  app.post('/api/v1/projects/:id/members', requireAuth, async (c) => {
    const actor = c.get('user')!;
    const pid = c.req.param('id');
    const view = await loadProjectView(c.env.DB, actor.id, pid);
    if (!view) return apiError(c, 404, 'not_found', 'project not found');
    if (view.role !== 'owner' && view.role !== 'admin') {
      return apiError(c, 403, 'forbidden', 'your role on this project does not allow adding members');
    }

    const body = await readJsonBody<{ email?: unknown; userId?: unknown; role?: unknown }>(c.req.raw, 16 * 1024);
    if (!body) return apiError(c, 400, 'invalid_input', 'invalid JSON body');

    const roleStr = typeof body.role === 'string' ? body.role : '';
    if (!validMemberRole(roleStr) || !canGrantRole(view.role, roleStr)) {
      return apiError(c, 403, 'forbidden', 'cannot grant requested role');
    }

    const targetRow =
      typeof body.userId === 'string' && body.userId
        ? await c.env.DB.prepare(`SELECT id FROM users WHERE id = ?1 AND status = 'active'`).bind(body.userId).first<{ id: string }>()
        : typeof body.email === 'string' && body.email
          ? await c.env.DB
              .prepare(`SELECT id FROM users WHERE email = ?1 AND status = 'active'`)
              .bind(normalizeEmail(body.email))
              .first<{ id: string }>()
          : null;

    if (!targetRow) return apiError(c, 404, 'user_not_found', 'no account matches this user');
    if (targetRow.id === actor.id) return apiError(c, 400, 'invalid_input', 'you are already on this project');

    const already = await c.env.DB
      .prepare(`SELECT 1 FROM project_members WHERE project_id = ?1 AND user_id = ?2`)
      .bind(pid, targetRow.id)
      .first();
    if (already) return apiError(c, 409, 'already_member', 'this account is already a member of the project');

    const now = Date.now();
    const existingScope = await c.env.DB.prepare(`SELECT owner_id FROM project_scopes WHERE project_id = ?1`).bind(pid).first();
    const projStub = getProjectScopeStub(pid);

    if (!existingScope) {
      // First share: migrate personal project ops + fields + purges from owner's UserSyncDO -> ProjectScopeDO(pid)
      const ownerStub = getUserSyncStub(actor.id);
      const extracted = await ownerStub.extractAndRemoveProject(pid);
      await projStub.importExtracted(extracted);

      const seenEntities = new Map<string, string>();
      for (const f of extracted.fields) {
        seenEntities.set(`${f.entity}\0${f.entity_id}`, f.entity);
      }
      const pairs = Array.from(seenEntities.entries()).map(([k, entity]) => ({
        entity,
        entity_id: k.slice(entity.length + 1),
      }));
      for (let i = 0; i < pairs.length; i += 50) {
        const chunk = pairs.slice(i, i + 50);
        await c.env.DB.batch(
          chunk.map((item) =>
            c.env.DB
              .prepare(`INSERT OR IGNORE INTO shared_entities(entity, entity_id, project_id) VALUES (?1, ?2, ?3)`)
              .bind(item.entity, item.entity_id, pid),
          ),
        );
      }

      await c.env.DB.batch([
        c.env.DB.prepare(`INSERT INTO project_scopes(project_id, owner_id, created_at) VALUES (?1, ?2, ?3)`).bind(pid, actor.id, now),
        c.env.DB
          .prepare(
            `INSERT INTO project_members(project_id, user_id, role, added_by, backfill, backfill_seq, created_at)
             VALUES (?1, ?2, 'owner', ?2, 0, 0, ?3)`,
          )
          .bind(pid, actor.id, now),
        c.env.DB
          .prepare(
            `INSERT INTO project_grants(project_id, subject_kind, subject_id, role, added_by, created_at)
             VALUES (?1, 'user', ?2, 'owner', ?2, ?3)`,
          )
          .bind(pid, actor.id, now),
      ]);
    }

    const topSeq = await projStub.getTopSeq();
    await c.env.DB.batch([
      c.env.DB
        .prepare(
          `INSERT INTO project_grants(project_id, subject_kind, subject_id, role, added_by, created_at)
           VALUES (?1, 'user', ?2, ?3, ?4, ?5)`,
        )
        .bind(pid, targetRow.id, roleStr, actor.id, now),
      c.env.DB
        .prepare(
          `INSERT INTO project_members(project_id, user_id, role, added_by, backfill, backfill_seq, created_at)
           VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6)`,
        )
        .bind(pid, targetRow.id, roleStr, actor.id, topSeq, now),
    ]);

    const updatedView = await loadProjectView(c.env.DB, actor.id, pid);
    return c.json(updatedView, 201);
  });

  app.patch('/api/v1/projects/:id/members/:userId', requireAuth, async (c) => {
    const actor = c.get('user')!;
    const pid = c.req.param('id');
    const targetId = c.req.param('userId');
    const view = await loadProjectView(c.env.DB, actor.id, pid);
    if (!view) return apiError(c, 404, 'not_found', 'project not found');

    const target = view.members.find((m) => m.userId === targetId);
    if (!target) return apiError(c, 404, 'not_found', 'member not found');
    if (target.role === 'owner') return apiError(c, 403, 'forbidden', 'cannot change owner role here');

    const body = await readJsonBody<{ role?: unknown }>(c.req.raw, 8 * 1024);
    const roleStr = typeof body?.role === 'string' ? body.role : '';
    if (!validMemberRole(roleStr) || !canGrantRole(view.role, roleStr) || (view.role === 'admin' && target.role === 'admin')) {
      return apiError(c, 403, 'forbidden', 'cannot set requested role');
    }

    await c.env.DB.batch([
      c.env.DB
        .prepare(`UPDATE project_grants SET role = ?1 WHERE project_id = ?2 AND subject_kind = 'user' AND subject_id = ?3`)
        .bind(roleStr, pid, targetId),
      c.env.DB.prepare(`UPDATE project_members SET role = ?1 WHERE project_id = ?2 AND user_id = ?3`).bind(roleStr, pid, targetId),
    ]);

    return c.json(await loadProjectView(c.env.DB, actor.id, pid));
  });

  app.delete('/api/v1/projects/:id/members/:userId', requireAuth, async (c) => {
    const actor = c.get('user')!;
    const pid = c.req.param('id');
    const targetId = c.req.param('userId');
    const view = await loadProjectView(c.env.DB, actor.id, pid);
    if (!view) return apiError(c, 404, 'not_found', 'project not found');

    const target = view.members.find((m) => m.userId === targetId);
    if (!target) return apiError(c, 404, 'not_found', 'member not found');
    if (target.role === 'owner') return apiError(c, 409, 'owner_must_transfer', 'owner cannot leave without transferring');
    if (targetId !== actor.id && view.role !== 'owner' && !(view.role === 'admin' && (target.role === 'editor' || target.role === 'viewer'))) {
      return apiError(c, 403, 'forbidden', 'forbidden');
    }

    await c.env.DB.batch([
      c.env.DB.prepare(`DELETE FROM project_grants WHERE project_id = ?1 AND subject_kind = 'user' AND subject_id = ?2`).bind(pid, targetId),
      c.env.DB.prepare(`DELETE FROM project_members WHERE project_id = ?1 AND user_id = ?2`).bind(pid, targetId),
    ]);
    await getUserSyncStub(targetId).removeBackfill(pid);

    const res = await getProjectScopeStub(pid).unassignMemberTasks(view.ownerId, targetId, Date.now());
    if (res.newOps.length > 0) {
      const members = await getProjectMemberUserIds(c.env.DB, pid);
      await Promise.all(members.map((m) => getUserSyncStub(m).recordRemoteEvents(pid, res.newOps, [])));
    }

    return c.body(null, 204);
  });

  app.post('/api/v1/projects/:id/transfer', requireAuth, async (c) => {
    const actor = c.get('user')!;
    const pid = c.req.param('id');
    const view = await loadProjectView(c.env.DB, actor.id, pid);
    if (!view) return apiError(c, 404, 'not_found', 'project not found');
    if (view.role !== 'owner') return apiError(c, 403, 'forbidden', 'only the project owner can transfer ownership');

    const body = await readJsonBody<{ userId?: unknown }>(c.req.raw, 8 * 1024);
    const nextOwner = typeof body?.userId === 'string' ? body.userId : '';
    if (!nextOwner || nextOwner === actor.id || !view.members.some((m) => m.userId === nextOwner)) {
      return apiError(c, 400, 'invalid_input', 'target must be an existing member');
    }

    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE project_scopes SET owner_id = ?1 WHERE project_id = ?2`).bind(nextOwner, pid),
      c.env.DB.prepare(`UPDATE project_members SET role = 'admin' WHERE project_id = ?1 AND user_id = ?2`).bind(pid, actor.id),
      c.env.DB.prepare(`UPDATE project_members SET role = 'owner' WHERE project_id = ?1 AND user_id = ?2`).bind(pid, nextOwner),
      c.env.DB
        .prepare(`UPDATE project_grants SET role = 'admin' WHERE project_id = ?1 AND subject_kind = 'user' AND subject_id = ?2`)
        .bind(pid, actor.id),
      c.env.DB
        .prepare(`UPDATE project_grants SET role = 'owner' WHERE project_id = ?1 AND subject_kind = 'user' AND subject_id = ?2`)
        .bind(pid, nextOwner),
    ]);

    return c.json(await loadProjectView(c.env.DB, actor.id, pid));
  });
}
