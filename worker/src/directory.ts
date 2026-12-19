import type {
  MembershipGrant,
  MembershipMember,
  MembershipView,
  ProjectRole,
  WorkspaceGroup,
  WorkspacePerson,
  WorkspaceRole,
  WorkspaceView,
} from './types.ts';
import { nameId } from './utils.ts';

export async function defaultWorkspaceId(userId: string): Promise<string> {
  return nameId('workspace', userId);
}

export async function ensureDefaultWorkspace(db: D1Database, userId: string, userName: string, nowMs: number): Promise<string> {
  const existing = await db
    .prepare(`SELECT id FROM workspaces WHERE owner_id = ?1 AND kind = 'default'`)
    .bind(userId)
    .first<{ id: string }>();
  if (existing) return existing.id;

  const wsId = await defaultWorkspaceId(userId);
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO workspaces(id, kind, owner_id, name, icon, color, features_json, created_at)
         VALUES (?1, 'default', ?2, ?3, '', '', '{}', ?4)`,
      )
      .bind(wsId, userId, userName || 'Personal', nowMs),
    db
      .prepare(
        `INSERT OR IGNORE INTO workspace_members(workspace_id, user_id, role, added_by, created_at)
         VALUES (?1, ?2, 'owner', ?2, ?3)`,
      )
      .bind(wsId, userId, nowMs),
  ]);
  return wsId;
}

export async function listUserWorkspaces(db: D1Database, userId: string): Promise<WorkspaceView[]> {
  const wsRows = (
    await db
      .prepare(
        `SELECT w.id, w.kind, w.owner_id, w.name, w.icon, w.color, w.features_json, wm.role
         FROM workspace_members wm
         JOIN workspaces w ON w.id = wm.workspace_id
         WHERE wm.user_id = ?1 AND w.deleted_at IS NULL
         ORDER BY CASE WHEN w.kind = 'default' THEN 0 ELSE 1 END, w.created_at, w.id`,
      )
      .bind(userId)
      .all<{
        id: string;
        kind: string;
        owner_id: string;
        name: string;
        icon: string;
        color: string;
        features_json: string;
        role: WorkspaceRole;
      }>()
  ).results;

  if (wsRows.length === 0) return [];

  const wsIds = wsRows.map((w) => w.id);
  const ph = wsIds.map((_, i) => `?${i + 1}`).join(',');

  const memberRows = (
    await db
      .prepare(
        `SELECT m.workspace_id, m.user_id, u.name, m.role
         FROM workspace_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.workspace_id IN (${ph})
         ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.name, m.user_id`,
      )
      .bind(...wsIds)
      .all<{ workspace_id: string; user_id: string; name: string; role: WorkspaceRole }>()
  ).results;

  const groupRows = (
    await db
      .prepare(
        `SELECT g.id, g.workspace_id, g.name, gm.user_id
         FROM groups g
         LEFT JOIN group_members gm ON gm.group_id = g.id
         WHERE g.workspace_id IN (${ph}) AND g.deleted_at IS NULL
         ORDER BY g.name, g.id, gm.user_id`,
      )
      .bind(...wsIds)
      .all<{ id: string; workspace_id: string; name: string; user_id: string | null }>()
  ).results;

  const membersByWs = new Map<string, WorkspacePerson[]>();
  for (const r of memberRows) {
    const arr = membersByWs.get(r.workspace_id) ?? [];
    arr.push({ userId: r.user_id, name: r.name, role: r.role });
    membersByWs.set(r.workspace_id, arr);
  }

  const groupsByWs = new Map<string, Map<string, WorkspaceGroup>>();
  for (const r of groupRows) {
    let wsMap = groupsByWs.get(r.workspace_id);
    if (!wsMap) {
      wsMap = new Map();
      groupsByWs.set(r.workspace_id, wsMap);
    }
    let g = wsMap.get(r.id);
    if (!g) {
      g = { id: r.id, name: r.name, members: [] };
      wsMap.set(r.id, g);
    }
    if (r.user_id) g.members.push(r.user_id);
  }

  return wsRows.map((w) => {
    let features: Record<string, boolean> = {};
    try {
      const parsed = JSON.parse(w.features_json || '{}');
      if (parsed && typeof parsed === 'object') features = parsed;
    } catch {
      features = {};
    }
    return {
      id: w.id,
      name: w.name,
      icon: w.icon,
      color: w.color,
      default: w.kind === 'default',
      role: w.role,
      ownerId: w.owner_id,
      features,
      members: membersByWs.get(w.id) ?? [],
      groups: Array.from(groupsByWs.get(w.id)?.values() ?? []),
    };
  });
}

export interface ProjectAccessRow {
  project_id: string;
  role: ProjectRole;
  owner_id: string;
  backfill: number;
  backfill_seq: number;
}

export async function listUserProjectAccess(db: D1Database, userId: string): Promise<ProjectAccessRow[]> {
  return (
    await db
      .prepare(
        `SELECT pm.project_id, pm.role, ps.owner_id, pm.backfill, pm.backfill_seq
         FROM project_members pm
         JOIN project_scopes ps ON ps.project_id = pm.project_id
         WHERE pm.user_id = ?1
         ORDER BY pm.project_id`,
      )
      .bind(userId)
      .all<ProjectAccessRow>()
  ).results;
}

export async function listProjectMembershipsForSync(db: D1Database, userId: string): Promise<MembershipView[]> {
  const accessRows = await listUserProjectAccess(db, userId);
  if (accessRows.length === 0) return [];

  const pids = accessRows.map((r) => r.project_id);
  const ph = pids.map((_, i) => `?${i + 1}`).join(',');

  const memberRows = (
    await db
      .prepare(
        `SELECT pm.project_id, pm.user_id, pm.role, pm.via, u.name, u.email
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id IN (${ph})
         ORDER BY pm.project_id, CASE pm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END, u.name`,
      )
      .bind(...pids)
      .all<{ project_id: string; user_id: string; role: ProjectRole; via: string; name: string; email: string }>()
  ).results;

  const grantRows = (
    await db
      .prepare(
        `SELECT pg.project_id, pg.subject_id, pg.role, g.name
         FROM project_grants pg
         JOIN groups g ON g.id = pg.subject_id
         WHERE pg.project_id IN (${ph}) AND pg.subject_kind = 'group' AND g.deleted_at IS NULL
         ORDER BY g.name`,
      )
      .bind(...pids)
      .all<{ project_id: string; subject_id: string; role: ProjectRole; name: string }>()
  ).results;

  const grantsByProject = new Map<string, MembershipGrant[]>();
  const groupNames = new Map<string, string>();
  for (const g of grantRows) {
    groupNames.set(g.subject_id, g.name);
    const arr = grantsByProject.get(g.project_id) ?? [];
    arr.push({ kind: 'group', groupId: g.subject_id, name: g.name, role: g.role });
    grantsByProject.set(g.project_id, arr);
  }

  const membersByProject = new Map<string, MembershipMember[]>();
  for (const m of memberRows) {
    const viaIds = m.via ? m.via.split(',').filter(Boolean) : [];
    const arr = membersByProject.get(m.project_id) ?? [];
    arr.push({
      userId: m.user_id,
      name: m.name,
      email: m.email,
      role: m.role,
      via: viaIds.map((id) => ({ id, name: groupNames.get(id) ?? '' })),
    });
    membersByProject.set(m.project_id, arr);
  }

  return accessRows.map((a) => ({
    projectId: a.project_id,
    role: a.role,
    ownerId: a.owner_id,
    members: membersByProject.get(a.project_id) ?? [],
    grants: grantsByProject.get(a.project_id) ?? [],
  }));
}

export async function getProjectMemberUserIds(db: D1Database, projectId: string): Promise<string[]> {
  const rows = (
    await db
      .prepare(`SELECT user_id FROM project_members WHERE project_id = ?1 ORDER BY user_id`)
      .bind(projectId)
      .all<{ user_id: string }>()
  ).results;
  return rows.map((r) => r.user_id);
}
