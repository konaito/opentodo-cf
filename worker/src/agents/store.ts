import type { AuthUser } from '../types.ts';
import { randomId, sha256Hex } from '../utils.ts';

export const MAX_AGENTS = 20;
export const MAX_TOKENS = 5;
export const MAX_NAME = 60;
export const DEFAULT_EXPIRY_DAYS = 90;
export const MAX_EXPIRY_DAYS = 365;
export const REQUESTS_PER_MINUTE = 60;
export const WRITES_PER_DAY = 200;

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const LAST_USED_EVERY_MS = 10 * MINUTE_MS;
const KEY_SHAPE = /^otak_[A-Za-z0-9_-]{43}$/;

export interface AgentView {
  id: string;
  name: string;
  kind: 'agent';
  ownerId: string;
  createdAt: number;
  disabledAt?: number;
}

export interface TokenView {
  id: string;
  name: string;
  scope: 'agent';
  createdAt: number;
  lastUsedAt: number | null;
  expiresAt: number;
}

export interface AgentCaller {
  agentId: string;
  name: string;
  tokenId: string;
  owner: Pick<AuthUser, 'id' | 'email' | 'status'>;
  encrypted: boolean;
  usage: { minute: number; minuteRequests: number; day: number; dayWrites: number; lastUsedAt: number | null };
}

interface AgentRow {
  id: string;
  name: string;
  owner_id: string;
  created_at: number;
  disabled_at: number | null;
}

const agentView = (row: AgentRow): AgentView => ({
  id: row.id,
  name: row.name,
  kind: 'agent',
  ownerId: row.owner_id,
  createdAt: row.created_at,
  ...(row.disabled_at === null ? {} : { disabledAt: row.disabled_at }),
});

export async function listAgents(db: D1Database, ownerId: string): Promise<AgentView[]> {
  const { results } = await db
    .prepare(`SELECT id, name, owner_id, created_at, disabled_at FROM agents WHERE owner_id = ?1 AND deleted_at IS NULL ORDER BY created_at, id`)
    .bind(ownerId)
    .all<AgentRow>();
  return results.map(agentView);
}

export async function findAgent(db: D1Database, ownerId: string, id: string): Promise<AgentView | null> {
  const row = await db
    .prepare(`SELECT id, name, owner_id, created_at, disabled_at FROM agents WHERE id = ?1 AND owner_id = ?2 AND deleted_at IS NULL`)
    .bind(id, ownerId)
    .first<AgentRow>();
  return row ? agentView(row) : null;
}

export async function createAgent(db: D1Database, ownerId: string, name: string): Promise<AgentView | null> {
  const agent: AgentView = { id: randomId('ag'), name, kind: 'agent', ownerId, createdAt: Date.now() };
  const { meta } = await db
    .prepare(
      `INSERT INTO agents(id, owner_id, name, created_at)
       SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM agents WHERE owner_id = ?2 AND deleted_at IS NULL) < ?5`,
    )
    .bind(agent.id, ownerId, name, agent.createdAt, MAX_AGENTS)
    .run();
  return meta.changes > 0 ? agent : null;
}

export async function setAgentDisabled(db: D1Database, ownerId: string, id: string, disabled: boolean): Promise<AgentView | null> {
  await db
    .prepare(`UPDATE agents SET disabled_at = ?1 WHERE id = ?2 AND owner_id = ?3 AND deleted_at IS NULL`)
    .bind(disabled ? Date.now() : null, id, ownerId)
    .run();
  return findAgent(db, ownerId, id);
}

export async function deleteAgent(db: D1Database, id: string): Promise<void> {
  await db.batch([
    db.prepare(`DELETE FROM agent_tokens WHERE agent_id = ?1`).bind(id),
    db.prepare(`UPDATE agents SET deleted_at = ?1 WHERE id = ?2`).bind(Date.now(), id),
  ]);
}

export async function agentNames(db: D1Database, ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const { results } = await db
      .prepare(`SELECT id, name FROM agents WHERE id IN (${chunk.map((_, n) => `?${n + 1}`).join(',')})`)
      .bind(...chunk)
      .all<{ id: string; name: string }>();
    for (const row of results) names.set(row.id, row.name);
  }
  return names;
}

export async function listTokens(db: D1Database, agentId: string): Promise<TokenView[]> {
  const { results } = await db
    .prepare(`SELECT id, name, created_at, last_used_at, expires_at FROM agent_tokens WHERE agent_id = ?1 ORDER BY created_at DESC, id`)
    .bind(agentId)
    .all<{ id: string; name: string; created_at: number; last_used_at: number | null; expires_at: number }>();
  return results.map((row) => ({
    id: row.id,
    name: row.name,
    scope: 'agent',
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
  }));
}

export async function createToken(db: D1Database, agentId: string, name: string, days: number): Promise<{ token: TokenView; secret: string } | null> {
  const secret = `otak_${randomId('', 32)}`;
  const createdAt = Date.now();
  const token: TokenView = { id: randomId('at'), name, scope: 'agent', createdAt, lastUsedAt: null, expiresAt: createdAt + days * DAY_MS };
  const { meta } = await db
    .prepare(
      `INSERT INTO agent_tokens(id, agent_id, name, key_hash, created_at, expires_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT COUNT(*) FROM agent_tokens WHERE agent_id = ?2) < ?7`,
    )
    .bind(token.id, agentId, name, await sha256Hex(secret), createdAt, token.expiresAt, MAX_TOKENS)
    .run();
  return meta.changes > 0 ? { token, secret } : null;
}

export async function deleteToken(db: D1Database, agentId: string, tokenId: string): Promise<boolean> {
  const { meta } = await db.prepare(`DELETE FROM agent_tokens WHERE id = ?1 AND agent_id = ?2`).bind(tokenId, agentId).run();
  return meta.changes > 0;
}

export async function callerOfKey(db: D1Database, key: string | null, now: number): Promise<AgentCaller | null> {
  if (!key || !KEY_SHAPE.test(key)) return null;
  const row = await db
    .prepare(
      `SELECT t.id AS token_id, t.last_used_at, a.id, a.name, a.minute, a.minute_requests, a.day, a.day_writes,
              u.id AS owner_id, u.email, u.status, e.user_id AS encrypted
       FROM agent_tokens t
       JOIN agents a ON a.id = t.agent_id
       JOIN users u ON u.id = a.owner_id
       LEFT JOIN encryption_keys e ON e.user_id = a.owner_id
       WHERE t.key_hash = ?1 AND t.expires_at > ?2 AND a.disabled_at IS NULL AND a.deleted_at IS NULL`,
    )
    .bind(await sha256Hex(key), now)
    .first<{
      token_id: string;
      last_used_at: number | null;
      id: string;
      name: string;
      minute: number;
      minute_requests: number;
      day: number;
      day_writes: number;
      owner_id: string;
      email: string;
      status: string;
      encrypted: string | null;
    }>();
  if (!row) return null;
  return {
    agentId: row.id,
    name: row.name,
    tokenId: row.token_id,
    owner: { id: row.owner_id, email: row.email, status: row.status },
    encrypted: row.encrypted !== null,
    usage: { minute: row.minute, minuteRequests: row.minute_requests, day: row.day, dayWrites: row.day_writes, lastUsedAt: row.last_used_at },
  };
}

export async function spend(db: D1Database, caller: AgentCaller, isWrite: boolean, now: number): Promise<{ retryAfter: number } | null> {
  const minute = Math.floor(now / MINUTE_MS);
  const day = Math.floor(now / DAY_MS);
  const { usage } = caller;
  const untilNextMinute = { retryAfter: Math.ceil(((minute + 1) * MINUTE_MS - now) / 1000) };
  const untilTomorrow = { retryAfter: Math.ceil(((day + 1) * DAY_MS - now) / 1000) };
  if (isWrite && usage.day >= day && usage.dayWrites >= WRITES_PER_DAY) return untilTomorrow;
  if (usage.minute >= minute && usage.minuteRequests >= REQUESTS_PER_MINUTE) return untilNextMinute;

  const { meta } = await db
    .prepare(
      `UPDATE agents SET
         minute_requests = CASE WHEN minute < ?2 THEN 1 ELSE minute_requests + 1 END,
         minute = MAX(minute, ?2),
         day_writes = CASE WHEN day < ?3 THEN ?4 ELSE day_writes + ?4 END,
         day = MAX(day, ?3)
       WHERE id = ?1 AND (minute < ?2 OR minute_requests < ?5) AND (?4 = 0 OR day < ?3 OR day_writes < ?6)`,
    )
    .bind(caller.agentId, minute, day, isWrite ? 1 : 0, REQUESTS_PER_MINUTE, WRITES_PER_DAY)
    .run();
  if (meta.changes === 0) {
    const latest = await db.prepare(`SELECT day, day_writes FROM agents WHERE id = ?1`).bind(caller.agentId).first<{ day: number; day_writes: number }>();
    return isWrite && latest && latest.day >= day && latest.day_writes >= WRITES_PER_DAY ? untilTomorrow : untilNextMinute;
  }
  if (usage.lastUsedAt === null || usage.lastUsedAt < now - LAST_USED_EVERY_MS) {
    await db
      .prepare(`UPDATE agent_tokens SET last_used_at = ?1 WHERE id = ?2 AND (last_used_at IS NULL OR last_used_at < ?3)`)
      .bind(now, caller.tokenId, now - LAST_USED_EVERY_MS)
      .run();
  }
  return null;
}
