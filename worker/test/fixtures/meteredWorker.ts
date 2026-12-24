import { ProjectScopeDO as RealProjectScopeDO, UserSyncDO as RealUserSyncDO } from '../../src/index.ts';
import app from '../../src/index.ts';
import { ScopeStorage } from '../../src/do/scopeStorage.ts';
import type { Env } from '../../src/types.ts';

let cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = [];

function metered(ctx: DurableObjectState) {
  const inner = ctx.storage.sql;
  const sql = {
    exec(query: string, ...bindings: unknown[]) {
      const cursor = inner.exec(query, ...bindings);
      cursors.push(cursor);
      return cursor;
    },
    get databaseSize() {
      return inner.databaseSize;
    },
  } as unknown as SqlStorage;
  return { sql, scope: new ScopeStorage(ctx.storage, sql) };
}

export class UserSyncDO extends RealUserSyncDO {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    Object.assign(this, metered(ctx));
  }
}

export class ProjectScopeDO extends RealProjectScopeDO {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    Object.assign(this, metered(ctx));
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    cursors = [];
    const answer = await app.fetch(request, env, ctx);
    const metered = new Response(answer.body, answer);
    metered.headers.set('X-Rows-Read', String(cursors.reduce((sum, cursor) => sum + cursor.rowsRead, 0)));
    metered.headers.set('X-Statements', String(cursors.length));
    return metered;
  },
};
