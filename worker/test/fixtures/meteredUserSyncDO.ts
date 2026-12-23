import { UserSyncDO } from '../../src/do/userSyncDO.ts';
import { ScopeStorage } from '../../src/do/scopeStorage.ts';
import type { ApplyBatchRpcInput, ScanQuery } from '../../src/do/scopeStorage.ts';
import type { Env } from '../../src/types.ts';

export interface RowCounts {
  rowsRead: number;
  rowsWritten: number;
}

class MeteredSql {
  cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = [];

  constructor(private readonly inner: SqlStorage) {}

  exec(query: string, ...bindings: unknown[]) {
    const cursor = this.inner.exec(query, ...bindings);
    this.cursors.push(cursor);
    return cursor;
  }

  get databaseSize(): number {
    return this.inner.databaseSize;
  }

  take(): RowCounts {
    const counts = this.cursors.reduce(
      (acc, c) => ({ rowsRead: acc.rowsRead + c.rowsRead, rowsWritten: acc.rowsWritten + c.rowsWritten }),
      { rowsRead: 0, rowsWritten: 0 },
    );
    this.cursors = [];
    return counts;
  }
}

export class MeteredUserSyncDO extends UserSyncDO {
  private readonly metered: MeteredSql;
  private readonly raw: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.raw = ctx.storage.sql;
    this.metered = new MeteredSql(ctx.storage.sql);
    const sql = this.metered as unknown as SqlStorage;
    Object.assign(this, { sql, scope: new ScopeStorage(ctx.storage, sql) });
  }

  async measuredApplyBatch(input: ApplyBatchRpcInput) {
    this.metered.take();
    const res = await this.applyBatch(input);
    return { applied: res.applied, rejected: res.rejected.map((r) => r.reason), ...this.metered.take() };
  }

  async measuredPull(cursor: number, device: string, limit: number, latestDocs: boolean) {
    this.metered.take();
    const res = await this.pullEventsSince(cursor, device, limit, latestDocs, null);
    return { ops: res.ops.length, cursor: res.cursor, ...this.metered.take() };
  }

  async measuredScan(query: ScanQuery) {
    this.metered.take();
    const res = await this.scan(query);
    return { found: res.found.length, next: res.next, ...this.metered.take() };
  }

  async deleteOpsUpTo(seq: number): Promise<void> {
    this.raw.exec(`DELETE FROM ops WHERE seq <= ?`, seq);
  }
}

export default {
  async fetch(request: Request, env: { METERED: DurableObjectNamespace<MeteredUserSyncDO> }): Promise<Response> {
    const { name, method, args } = (await request.json()) as { name: string; method: string; args: unknown[] };
    const stub = env.METERED.get(env.METERED.idFromName(name)) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    return Response.json((await stub[method](...args)) ?? null);
  },
};
