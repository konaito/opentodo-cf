import { exports } from 'cloudflare:workers';
import { Hono, type MiddlewareHandler } from 'hono';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import type { AuthUser, Env, WorkerExports } from './types.ts';
import {
  apiError,
  isCookieWriteAllowed,
  normalizeEmail,
  randomId,
  readJsonBody,
} from './utils.ts';
import { ensureDefaultWorkspace, listUserWorkspaces } from './directory.ts';
import { isKillSwitchActive } from './ratelimit.ts';
import { unavailableFor } from '../lib/unavailable.ts';

export interface AuthContextVars {
  user?: AuthUser;
  accessCaller?: AccessCaller;
}

export type AccessCaller =
  | { kind: 'user'; email: string; sub: string }
  | { kind: 'service'; commonName: string };

const doExports = exports as unknown as WorkerExports;

let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;
let cachedTeamDomain = '';

function normalizeTeamDomain(domain: string): string {
  const trimmed = domain.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`;
}

function jwksFor(teamDomain: string) {
  if (!cachedJwks || cachedTeamDomain !== teamDomain) {
    cachedJwks = createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`));
    cachedTeamDomain = teamDomain;
  }
  return cachedJwks;
}

export async function verifyAccessJwt(token: string, env: Env): Promise<JWTPayload | null> {
  const teamDomain = normalizeTeamDomain(env.CF_ACCESS_TEAM_DOMAIN ?? '');
  const aud = (env.CF_ACCESS_AUD ?? '').trim();
  if (!teamDomain || !aud) return null;
  try {
    const { payload } = await jwtVerify(token, jwksFor(teamDomain), {
      issuer: teamDomain,
      audience: aud,
    });
    return payload;
  } catch {
    return null;
  }
}

export function callerFromPayload(payload: JWTPayload | null): AccessCaller | null {
  if (!payload) return null;
  if (typeof payload.email === 'string' && payload.email.trim()) {
    return { kind: 'user', email: normalizeEmail(payload.email), sub: String(payload.sub ?? '') };
  }
  const cn = (payload as { common_name?: unknown }).common_name;
  if (typeof cn === 'string' && cn.trim()) {
    return { kind: 'service', commonName: cn.trim() };
  }
  return null;
}

export function isAllowedEmail(email: string, env: Env): boolean {
  if (env.ACCESS_ALLOWED_EMAILS === undefined) return true;
  return env.ACCESS_ALLOWED_EMAILS.split(',').some((allowed) => normalizeEmail(allowed) === email);
}

async function verifiedAccessCaller(req: Request, env: Env): Promise<AccessCaller | null> {
  const assertion = req.headers.get('cf-access-jwt-assertion');
  return assertion ? callerFromPayload(await verifyAccessJwt(assertion, env)) : null;
}

const refusedEmail = (caller: AccessCaller | null, env: Env) =>
  caller?.kind === 'user' && !isAllowedEmail(caller.email, env) ? caller.email : null;

export async function resolveAccessCaller(req: Request, env: Env): Promise<AccessCaller | null> {
  const caller = await verifiedAccessCaller(req, env);
  return refusedEmail(caller, env) ? null : caller;
}

// Each Access sign-out address clears only its own host's cookie:
// https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/#log-out-as-a-user
function accessSignOutUrl(req: Request, env: Env): string | null {
  const teamDomain = normalizeTeamDomain(env.CF_ACCESS_TEAM_DOMAIN ?? '');
  if (!teamDomain) return null;
  const { origin } = new URL(req.url);
  const team = new URL('/cdn-cgi/access/logout', teamDomain);
  team.searchParams.set('returnTo', `${origin}/api/v1/auth/continue`);
  const app = new URL('/cdn-cgi/access/logout', origin);
  app.searchParams.set('returnTo', team.href);
  return app.href;
}

function userView(row: { id: string; email: string; name: string; role: string; status: string; created_at: number }): AuthUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role === 'owner' ? 'owner' : 'member',
    status: row.status,
    createdAt: row.created_at,
  };
}

async function getOrCreateAccessUser(db: D1Database, email: string): Promise<AuthUser | 'deactivated'> {
  const existing = await db
    .prepare(`SELECT id, email, name, role, status, created_at FROM users WHERE email = ?1`)
    .bind(email)
    .first<{ id: string; email: string; name: string; role: string; status: string; created_at: number }>();

  if (existing) {
    if (existing.status !== 'active') return 'deactivated';
    await ensureDefaultWorkspace(db, existing.id, existing.name, existing.created_at);
    return userView(existing);
  }

  const now = Date.now();
  const id = randomId('u', 16);
  const name = email.split('@')[0] || 'User';

  await db
    .prepare(
      `INSERT OR IGNORE INTO users(id, email, name, role, status, created_at)
       VALUES (?1, ?2, ?3, 'member', 'active', ?4)`,
    )
    .bind(id, email, name, now)
    .run();

  const row = await db
    .prepare(`SELECT id, email, name, role, status, created_at FROM users WHERE email = ?1`)
    .bind(email)
    .first<{ id: string; email: string; name: string; role: string; status: string; created_at: number }>();
  if (!row) throw new Error('failed to provision access user');
  if (row.status !== 'active') return 'deactivated';

  await ensureDefaultWorkspace(db, row.id, row.name, now);
  return userView(row);
}

export const requireAuth: MiddlewareHandler<{ Bindings: Env; Variables: AuthContextVars }> = async (c, next) => {
  const caller = await resolveAccessCaller(c.req.raw, c.env);
  if (!caller) {
    return apiError(c, 401, 'unauthorized', 'Cloudflare Access authentication required');
  }
  if (caller.kind !== 'user') {
    return apiError(c, 403, 'forbidden', 'a human Cloudflare Access identity is required');
  }

  const method = c.req.method;
  const isWrite = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
  if (isWrite && !isCookieWriteAllowed(c.req.raw)) {
    return apiError(c, 403, 'bad_origin', 'cross-site request rejected');
  }
  if (isWrite && isKillSwitchActive(c.env)) {
    return apiError(c, 503, 'service_unavailable', 'writes are temporarily paused by the operator');
  }

  const user = await getOrCreateAccessUser(c.env.DB, caller.email);
  if (user === 'deactivated') {
    return apiError(c, 403, 'account_deactivated', 'this account is deactivated');
  }

  c.set('accessCaller', caller);
  c.set('user', user);
  return next();
};

export function registerAuthRoutes(app: Hono<{ Bindings: Env; Variables: AuthContextVars }>): void {
  app.get('/api/v1/auth/continue', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.redirect('/', 302);
  });

  app.get('/api/v1/auth/status', async (c) => {
    const caller = await verifiedAccessCaller(c.req.raw, c.env);
    const refused = refusedEmail(caller, c.env);
    if (!caller || caller.kind !== 'user' || refused) {
      return c.json({
        setupRequired: false,
        setupTokenRequired: false,
        signupAllowed: false,
        authenticated: false,
        user: null,
        version: '1.24.0-cf',
        accessAuth: true,
        passkeysAvailable: false,
        passkeyDomain: '',
        oidc: { enabled: false },
        outgoingEmail: { enabled: false },
        ...(refused ? { accessRefused: { email: refused, signOutUrl: accessSignOutUrl(c.req.raw, c.env) } } : {}),
      });
    }

    const user = await getOrCreateAccessUser(c.env.DB, caller.email);
    if (user === 'deactivated') {
      return apiError(c, 403, 'account_deactivated', 'this account is deactivated');
    }

    let encryption: unknown = null;
    const encRow = await c.env.DB.prepare(`SELECT record_json FROM encryption_keys WHERE user_id = ?1`)
      .bind(user.id)
      .first<{ record_json: string }>();
    if (encRow) {
      try {
        encryption = JSON.parse(encRow.record_json);
      } catch {
        encryption = null;
      }
    }

    return c.json({
      setupRequired: false,
      setupTokenRequired: false,
      signupAllowed: false,
      authenticated: true,
      user,
      version: '1.24.0-cf',
      accessAuth: true,
      passkeysAvailable: false,
      passkeyDomain: '',
      oidc: { enabled: false },
      outgoingEmail: { enabled: false },
      ...(encryption ? { encryption } : {}),
      unavailable: unavailableFor({ encrypted: encryption !== null }),
    });
  });

  app.post('/api/v1/auth/logout', (c) => {
    const redirect = accessSignOutUrl(c.req.raw, c.env);
    return redirect ? c.json({ redirect }) : c.body(null, 204);
  });

  app.get('/api/v1/me', requireAuth, async (c) => {
    const user = c.get('user')!;
    const workspaces = await listUserWorkspaces(c.env.DB, user.id);
    return c.json({ user, workspaces });
  });

  app.delete('/api/v1/me', requireAuth, async (c) => {
    const user = c.get('user')!;
    const body = await readJsonBody<{ confirmEmail?: unknown }>(c.req.raw, 32 * 1024);
    if (!body) return apiError(c, 400, 'invalid_input', 'invalid JSON body');

    if (typeof body.confirmEmail !== 'string' || normalizeEmail(body.confirmEmail) !== normalizeEmail(user.email)) {
      return apiError(c, 400, 'invalid_input', 'confirmation email does not match');
    }

    await deleteAccountCompletely(c.env, user.id);
    return c.body(null, 204);
  });

  app.get('/api/v1/me/profile', requireAuth, (c) => {
    const user = c.get('user')!;
    return c.json({ user, avatarVersion: 0, emailByLink: false, emailManagedBy: 'Cloudflare Access' });
  });

  app.patch('/api/v1/me/profile', requireAuth, async (c) => {
    const user = c.get('user')!;
    const body = await readJsonBody<{ name?: unknown }>(c.req.raw, 16 * 1024);
    if (!body || typeof body.name !== 'string' || !body.name.trim()) {
      return apiError(c, 400, 'invalid_input', 'a valid name is required');
    }
    const name = body.name.trim().slice(0, 80);
    await c.env.DB.prepare(`UPDATE users SET name = ?1 WHERE id = ?2`).bind(name, user.id).run();
    const updated: AuthUser = { ...user, name };
    return c.json({ user: updated, avatarVersion: 0, emailByLink: false, emailManagedBy: 'Cloudflare Access' });
  });

  app.post('/api/v1/me/sign-out-everywhere', requireAuth, (c) => {
    const redirect = accessSignOutUrl(c.req.raw, c.env);
    return c.json(redirect ? { redirect } : {});
  });

  app.get('/api/v1/me/encryption', requireAuth, async (c) => {
    const user = c.get('user')!;
    const row = await c.env.DB.prepare(`SELECT record_json FROM encryption_keys WHERE user_id = ?1`)
      .bind(user.id)
      .first<{ record_json: string }>();
    if (!row) return c.json({ enabled: false });
    return c.json(JSON.parse(row.record_json));
  });

  app.put('/api/v1/me/encryption', requireAuth, async (c) => {
    const user = c.get('user')!;
    const body = await readJsonBody<Record<string, unknown>>(c.req.raw, 64 * 1024);
    if (!body) return apiError(c, 400, 'invalid_input', 'invalid JSON body');
    await c.env.DB
      .prepare(
        `INSERT INTO encryption_keys(user_id, record_json, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(user_id) DO UPDATE SET record_json = excluded.record_json, updated_at = excluded.updated_at`,
      )
      .bind(user.id, JSON.stringify(body), Date.now())
      .run();
    return c.json(body);
  });

  app.delete('/api/v1/me/encryption', requireAuth, async (c) => {
    const user = c.get('user')!;
    await c.env.DB.prepare(`DELETE FROM encryption_keys WHERE user_id = ?1`).bind(user.id).run();
    return c.body(null, 204);
  });
}

export async function deleteAccountCompletely(env: Env, userId: string): Promise<void> {
  const now = Date.now();

  const ownedProjects = (
    await env.DB.prepare(`SELECT project_id FROM project_scopes WHERE owner_id = ?1`).bind(userId).all<{ project_id: string }>()
  ).results.map((r) => r.project_id);

  const ownedScopeIds = [`user:${userId}`, ...ownedProjects.map((p) => `project:${p}`)];
  const scopePh = ownedScopeIds.map((_, i) => `?${i + 2}`).join(',');
  const r2Rows = (
    await env.DB
      .prepare(`SELECT r2_key FROM attachment_refs WHERE owner_id = ?1 OR scope_id IN (${scopePh})`)
      .bind(userId, ...ownedScopeIds)
      .all<{ r2_key: string }>()
  ).results;
  const r2Keys = Array.from(new Set(r2Rows.map((r) => r.r2_key)));
  for (let i = 0; i < r2Keys.length; i += 500) {
    await env.BLOBS.delete(r2Keys.slice(i, i + 500));
  }

  for (const pid of ownedProjects) {
    const stub = doExports.ProjectScopeDO.get(doExports.ProjectScopeDO.idFromName(`project:${pid}`));
    await stub.wipeAll();
    await env.DB.prepare(`DELETE FROM shared_entities WHERE project_id = ?1`).bind(pid).run();
  }

  const joinedRows = (
    await env.DB
      .prepare(
        `SELECT pm.project_id, ps.owner_id
         FROM project_members pm
         JOIN project_scopes ps ON ps.project_id = pm.project_id
         WHERE pm.user_id = ?1 AND ps.owner_id != ?1`,
      )
      .bind(userId)
      .all<{ project_id: string; owner_id: string }>()
  ).results;

  for (const j of joinedRows) {
    const pStub = doExports.ProjectScopeDO.get(doExports.ProjectScopeDO.idFromName(`project:${j.project_id}`));
    const res = await pStub.unassignMemberTasks(j.owner_id, userId, now);
    if (res.newOps.length > 0) {
      const members = (
        await env.DB
          .prepare(`SELECT user_id FROM project_members WHERE project_id = ?1 AND user_id != ?2`)
          .bind(j.project_id, userId)
          .all<{ user_id: string }>()
      ).results;
      await Promise.all(
        members.map((m) => {
          const uStub = doExports.UserSyncDO.get(doExports.UserSyncDO.idFromName(`user:${m.user_id}`));
          return uStub.recordRemoteEvents(j.project_id, res.newOps, []);
        }),
      );
    }
  }

  const userStub = doExports.UserSyncDO.get(doExports.UserSyncDO.idFromName(`user:${userId}`));
  await userStub.wipeAll();

  const createdWorkspaces = (
    await env.DB
      .prepare(`SELECT id FROM workspaces WHERE owner_id = ?1 AND kind = 'created'`)
      .bind(userId)
      .all<{ id: string }>()
  ).results;
  for (const ws of createdWorkspaces) {
    const nextAdmin = await env.DB
      .prepare(
        `SELECT user_id FROM workspace_members WHERE workspace_id = ?1 AND user_id != ?2 ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, created_at LIMIT 1`,
      )
      .bind(ws.id, userId)
      .first<{ user_id: string }>();
    if (nextAdmin) {
      await env.DB.batch([
        env.DB.prepare(`UPDATE workspaces SET owner_id = ?1 WHERE id = ?2`).bind(nextAdmin.user_id, ws.id),
        env.DB.prepare(`UPDATE workspace_members SET role = 'owner' WHERE workspace_id = ?1 AND user_id = ?2`).bind(ws.id, nextAdmin.user_id),
      ]);
    } else {
      await env.DB.prepare(`DELETE FROM workspaces WHERE id = ?1`).bind(ws.id).run();
    }
  }

  await env.DB.batch([
    ...ownedProjects.flatMap((pid) => [
      env.DB.prepare(`DELETE FROM project_members WHERE project_id = ?1`).bind(pid),
      env.DB.prepare(`DELETE FROM project_grants WHERE project_id = ?1`).bind(pid),
      env.DB.prepare(`DELETE FROM project_scopes WHERE project_id = ?1`).bind(pid),
    ]),
    env.DB.prepare(`DELETE FROM project_members WHERE user_id = ?1`).bind(userId),
    env.DB.prepare(`DELETE FROM project_grants WHERE subject_kind = 'user' AND subject_id = ?1`).bind(userId),
    env.DB.prepare(`DELETE FROM attachment_refs WHERE owner_id = ?1`).bind(userId),
    env.DB.prepare(`DELETE FROM encryption_keys WHERE user_id = ?1`).bind(userId),
    env.DB.prepare(`DELETE FROM agent_tokens WHERE agent_id IN (SELECT id FROM agents WHERE owner_id = ?1)`).bind(userId),
    env.DB.prepare(`DELETE FROM agents WHERE owner_id = ?1`).bind(userId),
    env.DB.prepare(`DELETE FROM group_members WHERE user_id = ?1`).bind(userId),
    env.DB.prepare(`DELETE FROM workspace_members WHERE user_id = ?1`).bind(userId),
    env.DB.prepare(`DELETE FROM workspaces WHERE owner_id = ?1 AND kind = 'default'`).bind(userId),
    env.DB.prepare(`DELETE FROM users WHERE id = ?1`).bind(userId),
  ]);
}
