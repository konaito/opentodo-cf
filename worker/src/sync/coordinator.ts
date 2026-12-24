import { exports } from 'cloudflare:workers';
import type {
  Env,
  JsonObject,
  JsonValue,
  ProjectRole,
  PurgedEntity,
  Rejection,
  WireOp,
  WorkerExports,
} from '../types.ts';
import type { ApplyBatchResult, HistoryResult } from '../do/scopeStorage.ts';
import {
  ENTITY_TO_PLURAL,
  isDocField,
  MAX_OPS_PER_REQUEST,
  MAX_PULL_BYTES,
  PROJECT_CHILD,
  PURGEABLE,
  SERVER_DEVICE,
  splitUnknownNames,
  stampCompletedBy,
  TRASH_RETENTION_DAYS,
  wins,
} from './schema.ts';
import { getProjectMemberUserIds, listUserProjectAccess, type ProjectAccessRow } from '../directory.ts';
import { parseIntEnv, randomId } from '../utils.ts';

const doExports = exports as unknown as WorkerExports;

export function getUserSyncStub(userId: string) {
  return doExports.UserSyncDO.get(doExports.UserSyncDO.idFromName(`user:${userId}`));
}

export function getProjectScopeStub(projectId: string) {
  return doExports.ProjectScopeDO.get(doExports.ProjectScopeDO.idFromName(`project:${projectId}`));
}

export interface SyncBatchOptions {
  device: string;
  cursor: number;
  ops: WireOp[];
  strict?: boolean;
  refuseSkew?: boolean;
  confirmBackfill?: boolean;
  backfillAck?: number;
  latestDocs?: boolean;
  pushOnly?: boolean;
  allowReservedDevice?: boolean;
  maxLimit?: number;
}

export class SyncCoordinator {
  constructor(private readonly env: Env) {}

  async syncAndPull(
    userId: string,
    opts: SyncBatchOptions,
  ): Promise<{
    applied: number;
    duplicates: number;
    ops: WireOp[];
    cursor: number;
    hasMore: boolean;
    serverTime: number;
    generation: number;
    rejected: Rejection[];
    purged: PurgedEntity[];
    backfillSeq?: number;
    accessRows: ProjectAccessRow[];
    rejectedStrict?: { op: WireOp; reason: string; detail?: string };
  }> {
    const nowMs = Date.now();
    const accessRows = await listUserProjectAccess(this.env.DB, userId);
    const accessMap = new Map<string, ProjectRole>(accessRows.map((r) => [r.project_id, r.role]));
    const maxOpsPerUser = parseIntEnv(this.env.MAX_OPS_PER_USER, 50_000);
    const maxAttachmentBytes = parseIntEnv(this.env.MAX_ATTACHMENT_BYTES, 10 * 1024 * 1024);

    // 1. Apply incoming ops (partitioned cleanly into personal vs shared ProjectScopeDOs).
    const { known, refused } = splitUnknownNames(opts.ops);
    const applyRes = await this.applyPartitioned(userId, known, accessMap, {
      nowMs,
      strict: opts.strict ?? false,
      refuseSkew: opts.refuseSkew ?? false,
      allowReservedDevice: opts.allowReservedDevice ?? false,
      maxOpsPerUser,
      maxAttachmentBytes,
    });

    if (applyRes.rejectedStrict) {
      return {
        applied: 0,
        duplicates: 0,
        ops: [],
        cursor: opts.cursor,
        hasMore: false,
        serverTime: nowMs,
        generation: 1,
        rejected: [],
        purged: [],
        accessRows,
        rejectedStrict: applyRes.rejectedStrict,
      };
    }

    const rejected = [...applyRes.rejected, ...refused];
    const userStub = getUserSyncStub(userId);
    const generation = await userStub.getGeneration();

    if (opts.pushOnly) {
      const curCursor = await userStub.getCursor();
      return {
        applied: applyRes.applied,
        duplicates: applyRes.duplicates,
        ops: applyRes.restore,
        cursor: curCursor,
        hasMore: false,
        serverTime: nowMs,
        generation,
        rejected,
        purged: [],
        accessRows,
      };
    }

    // 2. Confirm any pending backfill page echoed by the device.
    const backfillIds = accessRows.filter((r) => r.backfill === 1 && r.backfill_seq > 0).map((r) => r.project_id);
    if (opts.confirmBackfill && (opts.backfillAck ?? 0) > 0 && opts.device && backfillIds.length > 0) {
      await userStub.ackBackfill(backfillIds, opts.device, opts.backfillAck!);
    }

    // 3. Stream next pending backfill page before regular cursor events.
    if (opts.device && backfillIds.length > 0) {
      for (const row of accessRows) {
        if (row.backfill !== 1 || row.backfill_seq <= 0) continue;
        const bf = await userStub.getOrInitBackfill(row.project_id, opts.device, row.backfill_seq);
        if (bf.doneSeq < bf.uptoSeq) {
          const projStub = getProjectScopeStub(row.project_id);
          const page = await projStub.pullBackfill(bf.doneSeq, bf.uptoSeq, opts.maxLimit ?? MAX_OPS_PER_REQUEST);
          await userStub.markBackfillServed(row.project_id, opts.device, page.servedSeq, Boolean(opts.confirmBackfill));
          if (page.ops.length > 0) {
            return {
              applied: applyRes.applied,
              duplicates: applyRes.duplicates,
              ops: [...page.ops, ...applyRes.restore],
              cursor: opts.cursor,
              hasMore: true,
              serverTime: nowMs,
              generation,
              rejected,
              purged: [],
              ...(opts.confirmBackfill ? { backfillSeq: page.servedSeq } : {}),
              accessRows,
            };
          }
        }
      }
    }

    // 4. Pull regular cursor page from UserSyncDO, restricting to personal + currently accessible shared projects.
    const allowedSources = ['personal', ...accessRows.map((r) => `project:${r.project_id}`)];
    const pulled = await userStub.pullEventsSince(
      opts.cursor,
      opts.device,
      opts.maxLimit ?? MAX_OPS_PER_REQUEST,
      opts.latestDocs ?? false,
      allowedSources,
      MAX_PULL_BYTES,
    );

    const opsOut = applyRes.restore.length > 0 ? [...pulled.ops, ...applyRes.restore] : pulled.ops;

    return {
      applied: applyRes.applied,
      duplicates: applyRes.duplicates,
      ops: opsOut,
      cursor: pulled.cursor,
      hasMore: pulled.more,
      serverTime: nowMs,
      generation,
      rejected,
      purged: pulled.purged,
      accessRows,
    };
  }

  async applyStrict(
    userId: string,
    ops: WireOp[],
    options: { allowReservedDevice?: boolean; fromAgent?: boolean; createOnly?: { entity: string; entityId: string } } = {},
  ): Promise<{ ok: true; applied: number; alreadyCreated: boolean } | { ok: false; reason: string; detail?: string }> {
    const stamped = await stampCompletedBy(userId, ops);
    const accessRows = await listUserProjectAccess(this.env.DB, userId);
    const accessMap = new Map<string, ProjectRole>(accessRows.map((r) => [r.project_id, r.role]));
    const maxOpsPerUser = parseIntEnv(this.env.MAX_OPS_PER_USER, 50_000);
    const maxAttachmentBytes = parseIntEnv(this.env.MAX_ATTACHMENT_BYTES, 10 * 1024 * 1024);

    const res = await this.applyPartitioned(userId, stamped, accessMap, {
      nowMs: Date.now(),
      strict: true,
      refuseSkew: false,
      allowReservedDevice: options.allowReservedDevice ?? true,
      maxOpsPerUser,
      maxAttachmentBytes,
      fromAgent: options.fromAgent,
      createOnly: options.createOnly,
    });
    if (res.rejectedStrict) {
      return { ok: false, reason: res.rejectedStrict.reason, detail: res.rejectedStrict.detail };
    }
    if (res.rejected.length > 0) {
      return { ok: false, reason: res.rejected[0].reason };
    }
    return { ok: true, applied: res.applied, alreadyCreated: res.alreadyCreated ?? false };
  }

  private async applyPartitioned(
    userId: string,
    ops: WireOp[],
    accessMap: Map<string, ProjectRole>,
    cfg: {
      nowMs: number;
      strict: boolean;
      refuseSkew: boolean;
      allowReservedDevice: boolean;
      maxOpsPerUser: number;
      maxAttachmentBytes: number;
      fromAgent?: boolean;
      createOnly?: { entity: string; entityId: string };
    },
  ): Promise<ApplyBatchResult> {
    if (ops.length === 0) {
      return { applied: 0, duplicates: 0, latestSeq: 0, rejected: [], restore: [], newOps: [] };
    }

    // Fast path: user has no shared projects -> 100% personal DO, zero extra D1 lookups.
    if (accessMap.size === 0) {
      const checked = this.filterAttachmentSizes(ops, cfg.maxAttachmentBytes, cfg.strict);
      if (checked.strictReject) {
        return { applied: 0, duplicates: 0, latestSeq: 0, rejected: [], restore: [], newOps: [], rejectedStrict: checked.strictReject };
      }
      const res = await getUserSyncStub(userId).applyBatch({
        userId,
        ops: checked.allowed,
        strict: cfg.strict,
        refuseSkew: cfg.refuseSkew,
        allowReservedDevice: cfg.allowReservedDevice,
        nowMs: cfg.nowMs,
        maxOpsTotal: cfg.maxOpsPerUser,
        fromAgent: cfg.fromAgent,
        createOnly: cfg.createOnly,
      });
      res.rejected.push(...checked.rejected);
      return res;
    }

    // Shared projects exist: resolve which ops target shared projects vs personal scope.
    const entityIds = Array.from(new Set(ops.map((o) => o.entityId)));
    const sharedByEntity = new Map<string, string>();
    for (let i = 0; i < entityIds.length; i += 80) {
      const chunk = entityIds.slice(i, i + 80);
      const ph = chunk.map((_, j) => `?${j + 1}`).join(',');
      const rows = (
        await this.env.DB
          .prepare(`SELECT entity, entity_id, project_id FROM shared_entities WHERE entity_id IN (${ph})`)
          .bind(...chunk)
          .all<{ entity: string; entity_id: string; project_id: string }>()
      ).results;
      for (const r of rows) {
        sharedByEntity.set(`${r.entity}\0${r.entity_id}`, r.project_id);
      }
    }

    // Determine winning project_id/parent refs inside batch for new entities.
    const batchProject = new Map<string, { pid: string | null; ts: number; device: string }>();
    const batchTaskOrNoteRef = new Map<string, { fkEntity: 'task' | 'note'; fkId: string }>();
    for (const op of ops) {
      if (PROJECT_CHILD.has(op.entity) && op.field === 'project_id') {
        const key = `${op.entity}\0${op.entityId}`;
        const prev = batchProject.get(key);
        if (!prev || wins(op.ts, op.device, prev.ts, prev.device)) {
          batchProject.set(key, { pid: typeof op.value === 'string' ? op.value : null, ts: op.ts, device: op.device });
        }
      }
      if ((op.entity === 'comment' || op.entity === 'attachment' || op.entity === 'time_entry') && (op.field === 'task_id' || op.field === 'note_id')) {
        if (typeof op.value === 'string' && op.value) {
          batchTaskOrNoteRef.set(`${op.entity}\0${op.entityId}`, {
            fkEntity: op.field === 'task_id' ? 'task' : 'note',
            fkId: op.value,
          });
        }
      }
    }

    // Check any referenced parent task/note IDs too.
    const fkIds = Array.from(new Set(Array.from(batchTaskOrNoteRef.values()).map((v) => v.fkId))).filter(
      (id) => !Array.from(sharedByEntity.keys()).some((k) => k.endsWith(`\0${id}`)),
    );
    for (let i = 0; i < fkIds.length; i += 80) {
      const chunk = fkIds.slice(i, i + 80);
      const ph = chunk.map((_, j) => `?${j + 1}`).join(',');
      const rows = (
        await this.env.DB
          .prepare(`SELECT entity, entity_id, project_id FROM shared_entities WHERE entity_id IN (${ph})`)
          .bind(...chunk)
          .all<{ entity: string; entity_id: string; project_id: string }>()
      ).results;
      for (const r of rows) sharedByEntity.set(`${r.entity}\0${r.entity_id}`, r.project_id);
    }

    const personalOps: WireOp[] = [];
    const byProject = new Map<string, WireOp[]>();
    const preRejected: Rejection[] = [];
    const newlySharedEntities: Array<{ entity: string; entity_id: string; project_id: string }> = [];

    for (const op of ops) {
      if (op.entity === 'attachment' && op.field === 'size' && typeof op.value === 'number' && op.value > cfg.maxAttachmentBytes) {
        if (cfg.strict) {
          return { applied: 0, duplicates: 0, latestSeq: 0, rejected: [], restore: [], newOps: [], rejectedStrict: { op, reason: 'too_large' } };
        }
        preRejected.push({ id: op.id, reason: 'too_large' });
        continue;
      }

      let targetProjectId: string | null = null;
      const existingProj = sharedByEntity.get(`${op.entity}\0${op.entityId}`);
      if (op.entity === 'project') {
        if (accessMap.has(op.entityId)) targetProjectId = op.entityId;
      } else if (PROJECT_CHILD.has(op.entity)) {
        const bp = batchProject.get(`${op.entity}\0${op.entityId}`);
        if (existingProj) {
          if (bp && bp.pid !== existingProj) {
            if (cfg.strict) return { applied: 0, duplicates: 0, latestSeq: 0, rejected: [], restore: [], newOps: [], rejectedStrict: { op, reason: 'scope_change' } };
            preRejected.push({ id: op.id, reason: 'scope_change' });
            continue;
          }
          targetProjectId = existingProj;
        } else if (bp?.pid && accessMap.has(bp.pid)) {
          targetProjectId = bp.pid;
        }
      } else if (op.entity === 'comment' || op.entity === 'attachment' || op.entity === 'time_entry') {
        if (existingProj) {
          targetProjectId = existingProj;
        } else {
          const ref = batchTaskOrNoteRef.get(`${op.entity}\0${op.entityId}`);
          if (ref) {
            const parentProj = sharedByEntity.get(`${ref.fkEntity}\0${ref.fkId}`) ?? batchProject.get(`${ref.fkEntity}\0${ref.fkId}`)?.pid ?? null;
            if (parentProj && accessMap.has(parentProj)) {
              targetProjectId = parentProj;
            }
          }
        }
      }

      if (targetProjectId) {
        if (!accessMap.has(targetProjectId)) {
          if (cfg.strict) return { applied: 0, duplicates: 0, latestSeq: 0, rejected: [], restore: [], newOps: [], rejectedStrict: { op, reason: 'forbidden' } };
          preRejected.push({ id: op.id, reason: 'forbidden' });
          continue;
        }
        const arr = byProject.get(targetProjectId) ?? [];
        arr.push(op);
        byProject.set(targetProjectId, arr);
        if (!existingProj && op.entity !== 'project') {
          newlySharedEntities.push({ entity: op.entity, entity_id: op.entityId, project_id: targetProjectId });
          sharedByEntity.set(`${op.entity}\0${op.entityId}`, targetProjectId);
        }
      } else {
        personalOps.push(op);
      }
    }

    const totalRes: ApplyBatchResult = {
      applied: 0,
      duplicates: 0,
      latestSeq: 0,
      rejected: [...preRejected],
      restore: [],
      newOps: [],
    };

    if (personalOps.length > 0) {
      const checked = this.filterAttachmentSizes(personalOps, cfg.maxAttachmentBytes, cfg.strict);
      if (checked.strictReject) return { ...totalRes, rejectedStrict: checked.strictReject };
      const r = await getUserSyncStub(userId).applyBatch({
        userId,
        ops: checked.allowed,
        strict: cfg.strict,
        refuseSkew: cfg.refuseSkew,
        allowReservedDevice: cfg.allowReservedDevice,
        nowMs: cfg.nowMs,
        maxOpsTotal: cfg.maxOpsPerUser,
        fromAgent: cfg.fromAgent,
        createOnly: cfg.createOnly,
      });
      if (r.rejectedStrict) return r;
      if (r.alreadyCreated) totalRes.alreadyCreated = true;
      totalRes.applied += r.applied;
      totalRes.duplicates += r.duplicates;
      totalRes.rejected.push(...r.rejected, ...checked.rejected);
      totalRes.restore.push(...r.restore);
    }

    for (const [projectId, pOps] of byProject.entries()) {
      const role = accessMap.get(projectId);
      if (!role) continue;
      const r = await getProjectScopeStub(projectId).applyBatch({
        userId,
        role,
        ops: pOps,
        strict: cfg.strict,
        refuseSkew: cfg.refuseSkew,
        allowReservedDevice: cfg.allowReservedDevice,
        nowMs: cfg.nowMs,
        fromAgent: cfg.fromAgent,
        createOnly: cfg.createOnly,
      });
      if (r.rejectedStrict) return r;
      if (r.alreadyCreated) totalRes.alreadyCreated = true;
      totalRes.applied += r.applied;
      totalRes.duplicates += r.duplicates;
      totalRes.rejected.push(...r.rejected);
      totalRes.restore.push(...r.restore);

      if (r.newOps.length > 0) {
        const members = await getProjectMemberUserIds(this.env.DB, projectId);
        await Promise.all(members.map((m) => getUserSyncStub(m).recordRemoteEvents(projectId, r.newOps, [])));
      }
    }

    if (newlySharedEntities.length > 0) {
      for (let i = 0; i < newlySharedEntities.length; i += 50) {
        const chunk = newlySharedEntities.slice(i, i + 50);
        await this.env.DB.batch(
          chunk.map((item) =>
            this.env.DB
              .prepare(`INSERT OR IGNORE INTO shared_entities(entity, entity_id, project_id) VALUES (?1, ?2, ?3)`)
              .bind(item.entity, item.entity_id, item.project_id),
          ),
        );
      }
    }

    return totalRes;
  }

  private filterAttachmentSizes(
    ops: WireOp[],
    maxBytes: number,
    strict: boolean,
  ): { allowed: WireOp[]; rejected: Rejection[]; strictReject?: { op: WireOp; reason: string } } {
    const tooLargeIds = new Set<string>();
    for (const op of ops) {
      if (op.entity === 'attachment' && op.field === 'size' && typeof op.value === 'number' && op.value > maxBytes) {
        if (strict) return { allowed: [], rejected: [], strictReject: { op, reason: 'too_large' } };
        tooLargeIds.add(op.entityId);
      }
    }
    if (tooLargeIds.size === 0) return { allowed: ops, rejected: [] };
    const allowed: WireOp[] = [];
    const rejected: Rejection[] = [];
    for (const op of ops) {
      if (op.entity === 'attachment' && tooLargeIds.has(op.entityId)) {
        rejected.push({ id: op.id, reason: 'too_large' });
      } else {
        allowed.push(op);
      }
    }
    return { allowed, rejected };
  }

  async getEntity(userId: string, entity: string, id: string): Promise<{ doc: Record<string, unknown>; projectId: string | null } | null> {
    const accessRows = await listUserProjectAccess(this.env.DB, userId);
    if (accessRows.length > 0) {
      const shared = await this.env.DB
        .prepare(`SELECT project_id FROM shared_entities WHERE entity = ?1 AND entity_id = ?2`)
        .bind(entity, id)
        .first<{ project_id: string }>();
      const targetPid = shared?.project_id ?? (entity === 'project' && accessRows.some((a) => a.project_id === id) ? id : null);
      if (targetPid) {
        if (!accessRows.some((a) => a.project_id === targetPid)) return null;
        const doc = await getProjectScopeStub(targetPid).getEntity(entity, id);
        return doc ? { doc, projectId: targetPid } : null;
      }
    }
    const doc = await getUserSyncStub(userId).getEntity(entity, id);
    return doc ? { doc, projectId: null } : null;
  }

  async listEntities(
    userId: string,
    entity: string,
    includeDeleted: boolean,
    match?: { field: string; values: string[] },
  ): Promise<Array<Record<string, unknown>>> {
    const accessRows = await listUserProjectAccess(this.env.DB, userId);
    const personal = await getUserSyncStub(userId).listEntities(entity, includeDeleted, match);
    if (accessRows.length === 0) return personal;

    const results = await Promise.all(
      accessRows.map((a) => getProjectScopeStub(a.project_id).listEntities(entity, includeDeleted, match)),
    );
    const seen = new Set<string>();
    const combined: Array<Record<string, unknown>> = [];
    for (const arr of [...results, personal]) {
      for (const item of arr) {
        const id = String(item.id);
        if (seen.has(id)) continue;
        seen.add(id);
        combined.push(item);
      }
    }
    combined.sort((a, b) => {
      const pa = typeof a.position === 'number' ? a.position : 0;
      const pb = typeof b.position === 'number' ? b.position : 0;
      if (pa !== pb) return pa - pb;
      const ca = typeof a.created_at === 'number' ? a.created_at : 0;
      const cb = typeof b.created_at === 'number' ? b.created_at : 0;
      return ca - cb;
    });
    return combined;
  }

  async history(userId: string, entity: string, id: string, before: number, limit: number): Promise<HistoryResult | null> {
    const found = await this.getEntity(userId, entity, id);
    if (found?.projectId) {
      return getProjectScopeStub(found.projectId).history(entity, id, before, limit);
    }
    return getUserSyncStub(userId).history(entity, id, before, limit);
  }

  async purgeEntity(userId: string, entity: string, id: string): Promise<{ ok: true } | { ok: false; code: 'not_found' | 'not_deleted' | 'forbidden' }> {
    const nowMs = Date.now();
    const accessRows = await listUserProjectAccess(this.env.DB, userId);
    const found = await this.getEntity(userId, entity, id);
    if (!found) return { ok: false, code: 'not_found' };
    if (found.doc.deleted_at === undefined || found.doc.deleted_at === null) {
      return { ok: false, code: 'not_deleted' };
    }

    let attachmentIds: string[] = [];
    let purged: PurgedEntity[] = [];

    if (found.projectId) {
      const role = accessRows.find((r) => r.project_id === found.projectId)?.role;
      if (role !== 'owner' && role !== 'admin' && entity !== 'task' && entity !== 'note') {
        return { ok: false, code: 'forbidden' };
      }
      if (entity === 'project' && role !== 'owner') {
        return { ok: false, code: 'forbidden' };
      }
      const res = await getProjectScopeStub(found.projectId).purgeEntity(userId, entity, id, nowMs);
      attachmentIds = res.attachmentIds;
      purged = res.purged;
      const members = await getProjectMemberUserIds(this.env.DB, found.projectId);
      await Promise.all(members.map((m) => getUserSyncStub(m).recordRemoteEvents(found.projectId!, [], res.purgeRows)));
    } else {
      const res = await getUserSyncStub(userId).purgeEntity(userId, entity, id, nowMs);
      attachmentIds = res.attachmentIds;
      purged = res.purged;
    }

    if (purged.length > 0) {
      await this.deleteAttachmentBlobs(attachmentIds);
      const pIds = purged.map((p) => p.id);
      for (let i = 0; i < pIds.length; i += 80) {
        const chunk = pIds.slice(i, i + 80);
        const ph = chunk.map((_, j) => `?${j + 1}`).join(',');
        await this.env.DB.prepare(`DELETE FROM shared_entities WHERE entity_id IN (${ph})`).bind(...chunk).run();
      }
    }
    return { ok: true };
  }

  async emptyTrash(userId: string): Promise<number> {
    const res = await getUserSyncStub(userId).emptyTrash(userId, Date.now());
    await this.deleteAttachmentBlobs(res.attachmentIds);
    return res.purged.length;
  }

  private async deleteAttachmentBlobs(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const ph = chunk.map((_, j) => `?${j + 1}`).join(',');
      const rows = (
        await this.env.DB.prepare(`SELECT id, r2_key, owner_id, size FROM attachment_refs WHERE id IN (${ph})`).bind(...chunk).all<{
          id: string;
          r2_key: string;
          owner_id: string;
          size: number;
        }>()
      ).results;
      if (rows.length > 0) {
        await this.env.BLOBS.delete(rows.map((r) => r.r2_key));
        await this.env.DB.batch(
          rows.flatMap((r) => [
            this.env.DB.prepare(`DELETE FROM attachment_refs WHERE id = ?1`).bind(r.id),
            this.env.DB
              .prepare(`UPDATE users SET storage_used_bytes = MAX(0, storage_used_bytes - ?1) WHERE id = ?2`)
              .bind(r.size, r.owner_id),
          ]),
        );
      }
    }
  }

  async exportAllEntities(userId: string): Promise<Record<string, JsonObject[]>> {
    const accessRows = await listUserProjectAccess(this.env.DB, userId);
    const personal = await getUserSyncStub(userId).exportAll();
    const projectExports = await Promise.all(accessRows.map((a) => getProjectScopeStub(a.project_id).exportAll()));

    const out: Record<string, JsonObject[]> = {};
    const addMap = (m: Record<string, JsonObject[]>) => {
      for (const [ent, items] of Object.entries(m)) {
        const key = ENTITY_TO_PLURAL[ent] ?? `${ent}s`;
        const normalizedKey =
          ent === 'memory'
            ? 'memory'
            : ent === 'review'
              ? 'review'
              : ent === 'resurface'
                ? 'resurface'
                : ent === 'user_prefs'
                  ? 'user_prefs'
                  : ent === 'project_prefs'
                    ? 'project_prefs'
                    : ent === 'habit_tally'
                      ? 'habit_tallies'
                      : ent === 'time_entry'
                        ? 'time_entries'
                        : key;
        const arr = out[normalizedKey] ?? [];
        arr.push(...items);
        out[normalizedKey] = arr;
      }
    };

    for (const pMap of projectExports) addMap(pMap);
    addMap(personal);
    return out;
  }
}

export function createSyncOpsForCreate(entity: string, id: string, body: Record<string, unknown>, ts: number): WireOp[] {
  const ops: WireOp[] = [];
  for (const [k, v] of Object.entries(body)) {
    if (k === 'id' || v === undefined) continue;
    if (k === 'fields' && v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [fid, fval] of Object.entries(v as Record<string, unknown>)) {
        if (fval === undefined) continue;
        ops.push({ id: randomId('op'), entity, entityId: id, field: `fields.${fid}`, value: fval as JsonValue, ts, device: SERVER_DEVICE });
      }
      continue;
    }
    ops.push({ id: randomId('op'), entity, entityId: id, field: k, value: v as JsonValue, ts, device: SERVER_DEVICE });
  }
  return ops;
}
