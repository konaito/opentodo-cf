import { DurableObject } from 'cloudflare:workers';
import type { Env, JsonObject, ProjectRole, PurgedEntity, WireOp } from '../types.ts';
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
import { canWriteRole, MAX_PULL_BYTES } from '../sync/schema.ts';

export class ProjectScopeDO extends DurableObject<Env> {
  private readonly scope: ScopeStorage;
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.scope = new ScopeStorage(ctx.storage, this.sql);
    ctx.blockConcurrencyWhile(async () => {
      initScopeTables(this.sql);
    });
  }

  async importExtracted(data: ExtractedScopeData): Promise<number> {
    return this.scope.importExtracted(data);
  }

  async getTopSeq(): Promise<number> {
    return this.scope.getMaxSeq();
  }

  async applyBatch(input: ApplyBatchRpcInput & { role: ProjectRole }): Promise<ApplyBatchResult> {
    return this.scope.applyBatch({
      ...input,
      roleCheck: (op) => (canWriteRole(input.role, op.entity, op.field) ? null : 'forbidden'),
    });
  }

  async pullBackfill(
    doneSeq: number,
    uptoSeq: number,
    limit: number,
    maxBytes = MAX_PULL_BYTES,
  ): Promise<{ ops: WireOp[]; servedSeq: number }> {
    const rows = this.sql
      .exec(
        `SELECT seq, op_id, user_id, entity, entity_id, field, value, ts, device
         FROM ops WHERE seq > ? AND seq <= ? ORDER BY seq LIMIT ?`,
        doneSeq,
        uptoSeq,
        limit,
      )
      .toArray() as Array<{
      seq: number;
      op_id: string;
      user_id: string;
      entity: string;
      entity_id: string;
      field: string;
      value: string;
      ts: number;
      device: string;
    }>;

    const ops: WireOp[] = [];
    const enc = new TextEncoder();
    let bytes = 0;
    let servedSeq = uptoSeq;

    for (const r of rows) {
      const len = enc.encode(r.value).length;
      if (ops.length > 0 && bytes + len > maxBytes) {
        servedSeq = ops[ops.length - 1].seq ?? doneSeq;
        break;
      }
      bytes += len;
      ops.push({
        id: r.op_id,
        entity: r.entity,
        entityId: r.entity_id,
        field: r.field,
        value: JSON.parse(r.value),
        ts: r.ts,
        device: r.device,
        seq: r.seq,
        actor: r.user_id,
      });
      servedSeq = r.seq;
    }

    if (rows.length < limit && ops.length === rows.length) {
      servedSeq = uptoSeq;
    }

    return { ops, servedSeq };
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
  ): Promise<{ purged: PurgedEntity[]; attachmentIds: string[]; purgeRows: Array<{ seq: number; entity: string; entity_id: string }> }> {
    return this.scope.purgeEntity(userId, entity, entityId, nowMs);
  }

  async exportAll(): Promise<Record<string, JsonObject[]>> {
    return this.scope.exportAll();
  }

  async unassignMemberTasks(
    ownerUserId: string,
    departedUserId: string,
    nowMs: number,
  ): Promise<ApplyBatchResult> {
    const tasks = this.sql
      .exec(`SELECT entity_id FROM scope_fields WHERE entity = 'task' AND field = 'assignee_id' AND value = ?`, JSON.stringify(departedUserId))
      .toArray() as Array<{ entity_id: string }>;
    if (tasks.length === 0) {
      return { applied: 0, duplicates: 0, latestSeq: this.scope.getMaxSeq(), rejected: [], restore: [], newOps: [] };
    }
    const ops: WireOp[] = tasks.map((t, idx) => ({
      id: `unassign_${departedUserId}_${t.entity_id}_${nowMs}_${idx}`,
      entity: 'task',
      entityId: t.entity_id,
      field: 'assignee_id',
      value: null,
      ts: nowMs,
      device: 'server',
    }));
    return this.applyBatch({
      userId: ownerUserId,
      role: 'owner',
      ops,
      allowReservedDevice: true,
      nowMs,
    });
  }

  async wipeAll(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
