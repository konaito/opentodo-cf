import { DurableObject } from 'cloudflare:workers';
import type { Env, JsonObject, PurgedEntity, StoredOp, WireOp } from '../types.ts';
import {
  type ApplyBatchResult,
  type ApplyBatchRpcInput,
  type ExtractedScopeData,
  type HistoryResult,
  type ScanQuery,
  type ScanResult,
  ScopeStorage,
  initScopeTables,
} from './scopeStorage.ts';
import { type AreaScanQuery, type AreaScanResult, AreaScan, type Looked } from './areaScan.ts';
import { isCompactField, isDocField, MAX_PULL_BYTES } from '../sync/schema.ts';

export class UserSyncDO extends DurableObject<Env> {
  private readonly scope: ScopeStorage;
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.scope = new ScopeStorage(ctx.storage, this.sql);
    ctx.blockConcurrencyWhile(async () => {
      initScopeTables(this.sql);
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS sync_meta (
          id         INTEGER PRIMARY KEY CHECK (id = 1),
          generation INTEGER NOT NULL DEFAULT 1
        );
        INSERT OR IGNORE INTO sync_meta(id, generation) VALUES (1, 1);

        CREATE TABLE IF NOT EXISTS sync_events (
          cursor      INTEGER PRIMARY KEY AUTOINCREMENT,
          source      TEXT NOT NULL,
          source_seq  INTEGER NOT NULL,
          op_json     TEXT,
          purge_json  TEXT,
          UNIQUE (source, source_seq)
        );
        DROP INDEX IF EXISTS sync_events_source;

        CREATE TABLE IF NOT EXISTS backfills (
          project_id TEXT NOT NULL,
          device     TEXT NOT NULL,
          upto_seq   INTEGER NOT NULL,
          done_seq   INTEGER NOT NULL DEFAULT 0,
          served_seq INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (project_id, device)
        );
      `);
    });
  }

  private nextEventCursor(): number {
    const row = this.sql.exec(`SELECT COALESCE(MAX(cursor), 0) AS c FROM sync_events`).one() as { c: number };
    return row.c;
  }

  async getGeneration(): Promise<number> {
    const row = this.sql.exec(`SELECT generation FROM sync_meta WHERE id = 1`).one() as { generation: number };
    return row.generation;
  }

  async getCursor(): Promise<number> {
    return this.nextEventCursor();
  }

  async getStats(): Promise<{ opsCount: number; cursor: number; dbBytes: number }> {
    return {
      opsCount: this.scope.getOpsCount(),
      cursor: this.nextEventCursor(),
      dbBytes: this.sql.databaseSize,
    };
  }

  async applyBatch(input: ApplyBatchRpcInput): Promise<ApplyBatchResult & { cursor: number }> {
    const res = this.ctx.storage.transactionSync(() => {
      const applied = this.scope.applyBatch(input);
      if (applied.rejectedStrict || applied.alreadyCreated) return { ...applied, cursor: this.nextEventCursor() };
      for (const op of applied.newOps) {
        this.sql.exec(
          `INSERT OR IGNORE INTO sync_events(source, source_seq, op_json) VALUES ('personal', ?, ?)`,
          op.seq,
          JSON.stringify({
            id: op.op_id,
            entity: op.entity,
            entityId: op.entity_id,
            field: op.field,
            value: JSON.parse(op.value_json),
            ts: op.ts,
            device: op.device,
            seq: op.seq,
            actor: op.user_id,
          } satisfies WireOp),
        );
      }
      return { ...applied, cursor: this.nextEventCursor() };
    });
    return res;
  }

  async recordRemoteEvents(projectId: string, ops: StoredOp[], purges: Array<{ seq: number; entity: string; entity_id: string }>): Promise<number> {
    return this.ctx.storage.transactionSync(() => {
      const source = `project:${projectId}`;
      for (const op of ops) {
        this.sql.exec(
          `INSERT OR IGNORE INTO sync_events(source, source_seq, op_json) VALUES (?, ?, ?)`,
          source,
          op.seq,
          JSON.stringify({
            id: op.op_id,
            entity: op.entity,
            entityId: op.entity_id,
            field: op.field,
            value: JSON.parse(op.value_json),
            ts: op.ts,
            device: op.device,
            seq: op.seq,
            actor: op.user_id,
          } satisfies WireOp),
        );
      }
      for (const p of purges) {
        // Negative source_seq? No, purge seq shares project ops seq space, guaranteed unique per project!
        this.sql.exec(
          `INSERT OR IGNORE INTO sync_events(source, source_seq, purge_json) VALUES (?, ?, ?)`,
          source,
          p.seq,
          JSON.stringify({ entity: p.entity, id: p.entity_id } satisfies PurgedEntity),
        );
      }
      return this.nextEventCursor();
    });
  }

  async ackBackfill(projectIds: string[], device: string, ackSeq: number): Promise<void> {
    if (!device || ackSeq <= 0) return;
    this.ctx.storage.transactionSync(() => {
      if (projectIds.length === 0) return;
      const ph = projectIds.map(() => '?').join(',');
      this.sql.exec(
        `UPDATE backfills SET done_seq = MAX(done_seq, served_seq)
         WHERE device = ? AND served_seq = ? AND project_id IN (${ph})`,
        device,
        ackSeq,
        ...projectIds,
      );
    });
  }

  async getOrInitBackfill(
    projectId: string,
    device: string,
    projectTopSeq: number,
  ): Promise<{ uptoSeq: number; doneSeq: number }> {
    return this.ctx.storage.transactionSync(() => {
      const existing = this.sql
        .exec(`SELECT upto_seq, done_seq FROM backfills WHERE project_id = ? AND device = ?`, projectId, device)
        .toArray() as Array<{ upto_seq: number; done_seq: number }>;
      if (existing.length > 0) {
        return { uptoSeq: existing[0].upto_seq, doneSeq: existing[0].done_seq };
      }
      this.sql.exec(
        `INSERT INTO backfills(project_id, device, upto_seq, done_seq, served_seq) VALUES (?, ?, ?, 0, 0)`,
        projectId,
        device,
        projectTopSeq,
      );
      return { uptoSeq: projectTopSeq, doneSeq: 0 };
    });
  }

  async markBackfillServed(projectId: string, device: string, servedSeq: number, confirm: boolean): Promise<void> {
    this.ctx.storage.transactionSync(() => {
      if (confirm) {
        this.sql.exec(`UPDATE backfills SET served_seq = ? WHERE project_id = ? AND device = ?`, servedSeq, projectId, device);
      } else {
        this.sql.exec(`UPDATE backfills SET done_seq = MAX(done_seq, ?), served_seq = 0 WHERE project_id = ? AND device = ?`, servedSeq, projectId, device);
      }
    });
  }

  async removeBackfill(projectId: string): Promise<void> {
    this.sql.exec(`DELETE FROM backfills WHERE project_id = ?`, projectId);
  }

  async pullEventsSince(
    cursor: number,
    device: string,
    limit: number,
    latestDocs: boolean,
    allowedSources: string[] | null,
    maxBytes = MAX_PULL_BYTES,
  ): Promise<{ ops: WireOp[]; purged: PurgedEntity[]; cursor: number; more: boolean }> {
    const allowedSet = allowedSources ? new Set(allowedSources) : null;
    const rows = this.sql
      .exec(`SELECT cursor, source, source_seq, op_json, purge_json FROM sync_events WHERE cursor > ? ORDER BY cursor LIMIT ?`, cursor, limit + 1)
      .toArray() as Array<{
      cursor: number;
      source: string;
      source_seq: number;
      op_json: string | null;
      purge_json: string | null;
    }>;

    const ops: WireOp[] = [];
    const purged: PurgedEntity[] = [];
    let next = cursor;
    let more = false;
    let count = 0;
    let bytes = 0;

    // Track latest notes_doc sequence per (device, entity, entityId, field) in page if latestDocs
    const latestDocSeen = latestDocs ? new Map<string, number>() : null;

    for (const r of rows) {
      if (count === limit) {
        more = true;
        break;
      }
      if (allowedSet && !allowedSet.has(r.source)) {
        next = r.cursor;
        count++;
        continue;
      }
      if (r.purge_json) {
        purged.push(JSON.parse(r.purge_json) as PurgedEntity);
        next = r.cursor;
        count++;
        continue;
      }
      if (r.op_json) {
        const op = JSON.parse(r.op_json) as WireOp;
        if (device && op.device === device) {
          next = r.cursor;
          count++;
          continue;
        }
        if (latestDocs && r.source === 'personal' && isCompactField(op.entity, op.field)) {
          if (isDocField(op.entity, op.field)) {
            const key = `${op.device}\0${op.entity}\0${op.entityId}\0${op.field}`;
            let maxSeq = latestDocSeen!.get(key);
            if (maxSeq === undefined) {
              const row = this.sql
                .exec(
                  `SELECT MAX(seq) AS m FROM ops WHERE entity_id = ? AND entity = ? AND field = ? AND device = ?`,
                  op.entityId,
                  op.entity,
                  op.field,
                  op.device,
                )
                .one() as { m: number | null };
              maxSeq = row.m ?? 0;
              latestDocSeen!.set(key, maxSeq);
            }
            if (r.source_seq < maxSeq) {
              next = r.cursor;
              count++;
              continue;
            }
          }
        }
        const byteLen = new TextEncoder().encode(r.op_json).length;
        if (ops.length > 0 && bytes + byteLen > maxBytes) {
          more = true;
          break;
        }
        bytes += byteLen;
        ops.push({ ...op, seq: r.cursor });
      }
      next = r.cursor;
      count++;
    }

    return { ops, purged, cursor: next, more };
  }

  async getEntity(entity: string, entityId: string): Promise<JsonObject | null> {
    return this.scope.getEntity(entity, entityId);
  }

  async listEntities(
    entity: string,
    includeDeleted: boolean,
    match?: { field: string; values: string[] },
  ): Promise<JsonObject[]> {
    return this.scope.listEntities(entity, includeDeleted, match);
  }

  async scan(query: ScanQuery): Promise<ScanResult> {
    return this.scope.scan(query);
  }

  async scanArea(query: AreaScanQuery): Promise<AreaScanResult> {
    return new AreaScan(this.sql).scan(query);
  }

  async withParents(entity: string, ids: string[], fields: string[], max: number): Promise<Looked[]> {
    return new AreaScan(this.sql).withParents(entity, ids, fields, max);
  }

  async projectsBelow(id: string, levels: number, max: number): Promise<string[] | null> {
    return new AreaScan(this.sql).projectsBelow(id, levels, max);
  }

  async creationOpId(entity: string, entityId: string, device: string): Promise<string | null> {
    return this.scope.creationOpId(entity, entityId, device);
  }

  async history(entity: string, entityId: string, before: number, limit: number): Promise<HistoryResult | null> {
    return this.scope.history(entity, entityId, before, limit);
  }

  async purgeEntity(
    userId: string,
    entity: string,
    entityId: string,
    nowMs: number,
  ): Promise<{ purged: PurgedEntity[]; attachmentIds: string[]; cursor: number }> {
    return this.ctx.storage.transactionSync(() => {
      const res = this.scope.purgeEntity(userId, entity, entityId, nowMs);
      for (const p of res.purgeRows) {
        this.sql.exec(
          `INSERT OR IGNORE INTO sync_events(source, source_seq, purge_json) VALUES ('personal', ?, ?)`,
          p.seq,
          JSON.stringify({ entity: p.entity, id: p.entity_id } satisfies PurgedEntity),
        );
      }
      return { purged: res.purged, attachmentIds: res.attachmentIds, cursor: this.nextEventCursor() };
    });
  }

  async emptyTrash(userId: string, nowMs: number): Promise<{ purged: PurgedEntity[]; attachmentIds: string[]; cursor: number }> {
    return this.ctx.storage.transactionSync(() => {
      const res = this.scope.emptyTrash(userId, nowMs);
      for (const p of res.purgeRows) {
        this.sql.exec(
          `INSERT OR IGNORE INTO sync_events(source, source_seq, purge_json) VALUES ('personal', ?, ?)`,
          p.seq,
          JSON.stringify({ entity: p.entity, id: p.entity_id } satisfies PurgedEntity),
        );
      }
      return { purged: res.purged, attachmentIds: res.attachmentIds, cursor: this.nextEventCursor() };
    });
  }

  async exportAll(): Promise<Record<string, JsonObject[]>> {
    return this.scope.exportAll();
  }

  async extractAndRemoveProject(projectId: string): Promise<ExtractedScopeData> {
    return this.ctx.storage.transactionSync(() => {
      const extracted = this.scope.extractAndRemoveProject(projectId);
      // Clean sync_events pointers belonging exclusively to removed personal ops of that project?
      // Not required because existing devices already hold those ops past their cursor, and any new devices
      // syncing later won't see them in personal scope if backfill handles project history cleanly.
      // Remove personal ops that no longer exist from sync_events to avoid leaking moved ops.
      if (extracted.ops.length > 0) {
        const seqs = extracted.ops.map((o) => o.seq);
        for (let i = 0; i < seqs.length; i += 200) {
          const chunk = seqs.slice(i, i + 200);
          const ph = chunk.map(() => '?').join(',');
          this.sql.exec(`DELETE FROM sync_events WHERE source = 'personal' AND source_seq IN (${ph})`, ...chunk);
        }
      }
      return extracted;
    });
  }

  async wipeAll(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
