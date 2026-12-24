import type { JsonObject, JsonValue, PurgedEntity, Rejection, StoredOp, WireOp } from '../types.ts';
import {
  AGENT_NAME,
  isCompactField,
  isDocField,
  isReservedDevice,
  isServerDevice,
  isV2Op,
  MAX_FUTURE_SKEW_MS,
  MAX_PULL_BYTES,
  PURGEABLE,
  validateOp,
  wins,
} from '../sync/schema.ts';

export interface HistoryChange {
  opId: string;
  field: string;
  from: JsonValue;
  to: JsonValue;
  lost?: boolean;
}

export interface ChangeSet {
  ts: number;
  device: string;
  userId: string;
  changes: HistoryChange[];
}

export interface HistoryResult {
  entity: string;
  id: string;
  changeSets: ChangeSet[];
  more: boolean;
  before?: number;
}

export interface ApplyBatchRpcInput {
  userId: string;
  ops: WireOp[];
  strict?: boolean;
  refuseSkew?: boolean;
  allowReservedDevice?: boolean;
  nowMs: number;
  maxOpsTotal?: number;
  fromAgent?: boolean;
  createOnly?: { entity: string; entityId: string };
}

export interface ScanQuery {
  entity: string;
  over: string;
  value?: string;
  before?: ScanPosition;
  examine: number;
  limit: number;
  absent: string[];
  fields: string[];
}

export interface ScanPosition {
  value: string;
  row: number;
}

export interface ScanResult {
  found: JsonObject[];
  at: ScanPosition[];
  examined: number;
  next: ScanPosition | null;
}

export interface ApplyBatchInput extends ApplyBatchRpcInput {
  roleCheck?: (op: WireOp) => string | null;
}

export interface ApplyBatchResult {
  applied: number;
  duplicates: number;
  latestSeq: number;
  rejected: Rejection[];
  restore: WireOp[];
  newOps: StoredOp[];
  rejectedStrict?: { op: WireOp; reason: string; detail?: string };
  alreadyCreated?: boolean;
}

export interface ExtractedScopeData {
  ops: StoredOp[];
  fields: Array<{ entity: string; entity_id: string; field: string; value: string; ts: number; device: string }>;
  purges: Array<{ seq: number; user_id: string; entity: string; entity_id: string; purged_at: number }>;
}

const enc = new TextEncoder();

export const AGENT_SHARE_OF_OPS = 0.8;

export function initScopeTables(sql: SqlStorage): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS ops (
      seq         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     TEXT NOT NULL,
      op_id       TEXT NOT NULL,
      entity      TEXT NOT NULL,
      entity_id   TEXT NOT NULL,
      field       TEXT NOT NULL,
      value       TEXT NOT NULL,
      ts          INTEGER NOT NULL,
      device      TEXT NOT NULL,
      received_at INTEGER NOT NULL,
      UNIQUE (user_id, op_id)
    );
    CREATE INDEX IF NOT EXISTS ops_entity_device ON ops(entity_id, entity, field, device);
    DROP INDEX IF EXISTS ops_entity;
    DROP INDEX IF EXISTS ops_seq_device;

    CREATE TABLE IF NOT EXISTS scope_fields (
      entity    TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      field     TEXT NOT NULL,
      value     TEXT NOT NULL,
      ts        INTEGER NOT NULL,
      device    TEXT NOT NULL,
      PRIMARY KEY (entity, entity_id, field)
    );
    CREATE INDEX IF NOT EXISTS scope_fields_entity_del ON scope_fields(entity, field, value);
    CREATE INDEX IF NOT EXISTS scope_fields_project ON scope_fields(entity, value, entity_id) WHERE field = 'project_id';

    CREATE TABLE IF NOT EXISTS purges (
      seq       INTEGER PRIMARY KEY,
      user_id   TEXT NOT NULL,
      entity    TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      purged_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS purges_entity ON purges(entity_id, entity);
  `);
}

export class ScopeStorage {
  constructor(
    private readonly storage: DurableObjectStorage,
    private readonly sql: SqlStorage,
  ) {}

  getMaxSeq(): number {
    const opRow = this.sql.exec(`SELECT COALESCE(MAX(seq), 0) AS m FROM ops`).one() as { m: number };
    const purgeRow = this.sql.exec(`SELECT COALESCE(MAX(seq), 0) AS m FROM purges`).one() as { m: number };
    return Math.max(opRow.m, purgeRow.m);
  }

  getOpsCount(): number {
    const row = this.sql.exec(`SELECT COUNT(*) AS c FROM ops`).one() as { c: number };
    return row.c;
  }

  private reserveNextSeq(): number {
    const next = this.getMaxSeq() + 1;
    // sqlite_sequence has no UNIQUE index on name, so update/insert explicitly.
    const existing = this.sql.exec(`SELECT seq FROM sqlite_sequence WHERE name = 'ops'`).toArray();
    if (existing.length > 0) {
      this.sql.exec(`UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = 'ops'`, next);
    } else {
      this.sql.exec(`INSERT INTO sqlite_sequence(name, seq) VALUES ('ops', ?)`, next);
    }
    return next;
  }

  private isDuplicate(userId: string, opId: string): boolean {
    const rows = this.sql.exec(`SELECT 1 FROM ops WHERE user_id = ? AND op_id = ? LIMIT 1`, userId, opId).toArray();
    return rows.length > 0;
  }

  private isPurged(entity: string, entityId: string): boolean {
    const rows = this.sql.exec(`SELECT 1 FROM purges WHERE entity_id = ? AND entity = ? LIMIT 1`, entityId, entity).toArray();
    return rows.length > 0;
  }

  private wasCreated(entity: string, entityId: string): boolean {
    return this.readFieldWinner(entity, entityId, 'created_at') !== null || this.isPurged(entity, entityId);
  }

  creationOpId(entity: string, entityId: string, device: string): string | null {
    const rows = this.sql
      .exec(`SELECT op_id FROM ops WHERE entity_id = ? AND entity = ? AND field = 'created_at' AND device = ? LIMIT 1`, entityId, entity, device)
      .toArray() as Array<{ op_id: string }>;
    return rows[0]?.op_id ?? null;
  }

  private readFieldWinner(entity: string, entityId: string, field: string): WireOp | null {
    const rows = this.sql
      .exec(`SELECT value, ts, device FROM scope_fields WHERE entity = ? AND entity_id = ? AND field = ?`, entity, entityId, field)
      .toArray() as Array<{ value: string; ts: number; device: string }>;
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      id: `restore_${entity}_${entityId}_${field}`,
      entity,
      entityId,
      field,
      value: JSON.parse(row.value),
      ts: row.ts,
      device: row.device,
    };
  }

  applyBatch(input: ApplyBatchInput): ApplyBatchResult {
    return this.storage.transactionSync(() => {
      const result: ApplyBatchResult = {
        applied: 0,
        duplicates: 0,
        latestSeq: this.getMaxSeq(),
        rejected: [],
        restore: [],
        newOps: [],
      };
      if (input.createOnly && this.wasCreated(input.createOnly.entity, input.createOnly.entityId)) {
        return { ...result, alreadyCreated: true };
      }
      const refusedOps: WireOp[] = [];
      const opsLimit = input.maxOpsTotal ?? 0;
      // seq is AUTOINCREMENT and never reused, so the live op count never exceeds the highest seq.
      const mayPass = (limit: number) => opsLimit > 0 && result.latestSeq + input.ops.length > limit;
      const agentLimit = Math.floor(opsLimit * AGENT_SHARE_OF_OPS);
      if (input.fromAgent && mayPass(agentLimit) && this.getOpsCount() + input.ops.length > agentLimit) {
        return { ...result, rejectedStrict: { op: input.ops[0], reason: 'limit_ops_total' } };
      }
      const mayReachOpsLimit = mayPass(opsLimit);
      let currentOps = mayReachOpsLimit ? this.getOpsCount() : 0;

      for (const rawOp of input.ops) {
        const parsed = validateOp(rawOp);
        if (!parsed.ok) {
          if (input.strict) {
            return { ...result, rejectedStrict: { op: rawOp, reason: 'invalid_input', detail: parsed.error } };
          }
          result.rejected.push({ id: rawOp?.id ?? '', reason: 'invalid_input' });
          continue;
        }
        let op = parsed.op;

        if (!input.allowReservedDevice && isReservedDevice(op.device)) {
          if (input.strict) {
            return { ...result, rejectedStrict: { op, reason: 'forbidden', detail: 'reserved device name' } };
          }
          result.rejected.push({ id: op.id, reason: 'forbidden' });
          refusedOps.push(op);
          continue;
        }

        if (op.field === AGENT_NAME && !input.fromAgent) {
          if (input.strict) {
            return { ...result, rejectedStrict: { op, reason: 'forbidden', detail: 'agent_name is written by the agent routes only' } };
          }
          result.rejected.push({ id: op.id, reason: 'forbidden' });
          refusedOps.push(op);
          continue;
        }

        if (this.isDuplicate(input.userId, op.id)) {
          result.duplicates++;
          continue;
        }

        if (this.isPurged(op.entity, op.entityId)) {
          result.duplicates++;
          continue;
        }

        const skewed = op.ts > input.nowMs + MAX_FUTURE_SKEW_MS;
        if (skewed) {
          if (input.refuseSkew || isV2Op(op)) {
            if (input.strict) {
              return { ...result, rejectedStrict: { op, reason: 'clock_skew' } };
            }
            result.rejected.push({ id: op.id, reason: 'clock_skew', serverTime: input.nowMs });
            continue;
          }
          op = { ...op, ts: input.nowMs + MAX_FUTURE_SKEW_MS };
        }

        if (input.roleCheck) {
          const reason = input.roleCheck(op);
          if (reason) {
            if (input.strict) {
              return { ...result, rejectedStrict: { op, reason } };
            }
            result.rejected.push({ id: op.id, reason });
            refusedOps.push(op);
            continue;
          }
        }

        // Check immutable creation rules on comment/attachment/time_entry/habit_tally
        const authErr = this.checkAuthoredInvariants(op, input.userId);
        if (authErr) {
          if (input.strict) {
            return { ...result, rejectedStrict: { op, reason: authErr } };
          }
          result.rejected.push({ id: op.id, reason: authErr });
          refusedOps.push(op);
          continue;
        }

        if (mayReachOpsLimit && currentOps >= opsLimit) {
          if (input.strict) {
            return { ...result, rejectedStrict: { op, reason: 'limit_ops_total' } };
          }
          result.rejected.push({ id: op.id, reason: 'limit_ops_total' });
          continue;
        }

        const valueJson = JSON.stringify(op.value);
        this.sql.exec(
          `INSERT INTO ops(user_id, op_id, entity, entity_id, field, value, ts, device, received_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          input.userId,
          op.id,
          op.entity,
          op.entityId,
          op.field,
          valueJson,
          op.ts,
          op.device,
          input.nowMs,
        );
        const seqRow = this.sql.exec(`SELECT last_insert_rowid() AS seq`).one() as { seq: number };
        const seq = seqRow.seq;

        this.sql.exec(
          `INSERT INTO scope_fields(entity, entity_id, field, value, ts, device)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(entity, entity_id, field) DO UPDATE SET
             value = excluded.value,
             ts = excluded.ts,
             device = excluded.device
           WHERE excluded.ts > scope_fields.ts
              OR (excluded.ts = scope_fields.ts AND excluded.device > scope_fields.device)`,
          op.entity,
          op.entityId,
          op.field,
          valueJson,
          op.ts,
          op.device,
        );

        result.applied++;
        currentOps++;
        result.latestSeq = Math.max(result.latestSeq, seq);
        result.newOps.push({
          seq,
          op_id: op.id,
          user_id: input.userId,
          entity: op.entity,
          entity_id: op.entityId,
          field: op.field,
          value_json: valueJson,
          ts: op.ts,
          device: op.device,
          received_at: input.nowMs,
        });
      }

      if (refusedOps.length > 0) {
        const seenKeys = new Set<string>();
        for (const r of refusedOps) {
          const k = `${r.entity}\0${r.entityId}\0${r.field}`;
          if (seenKeys.has(k)) continue;
          seenKeys.add(k);
          const winner = this.readFieldWinner(r.entity, r.entityId, r.field);
          if (winner) result.restore.push(winner);
        }
      }

      return result;
    });
  }

  private checkAuthoredInvariants(op: WireOp, userId: string): string | null {
    if (op.entity === 'comment' || op.entity === 'attachment') {
      const existingAuthor = this.readFieldWinner(op.entity, op.entityId, 'author_id');
      if (existingAuthor) {
        if (op.field === 'task_id' || op.field === 'note_id' || op.field === 'author_id' || op.field === 'comment_id') {
          return 'forbidden';
        }
        if (op.entity === 'attachment' && op.field === 'uploaded_at' && !isServerDevice(op.device) && op.value !== null) {
          return 'forbidden';
        }
      } else if (op.field === 'author_id' && op.value !== userId) {
        return 'forbidden';
      }
    }
    if (op.entity === 'time_entry') {
      const existingUser = this.readFieldWinner('time_entry', op.entityId, 'user_id');
      if (existingUser) {
        if (op.field === 'task_id' || op.field === 'user_id') return 'forbidden';
        if (existingUser.value !== userId && op.field !== 'deleted_at') return 'forbidden';
      } else if (op.field === 'user_id' && op.value !== userId) {
        return 'forbidden';
      }
    }
    return null;
  }

  pullSince(
    cursor: number,
    device: string,
    limit: number,
    latestDocs = false,
    maxBytes = MAX_PULL_BYTES,
  ): { ops: WireOp[]; purged: PurgedEntity[]; cursor: number; more: boolean } {
    const rows = this.sql
      .exec(
        `SELECT seq, op_id, user_id, entity, entity_id, field, value, ts, device
         FROM ops WHERE seq > ? ORDER BY seq LIMIT ?`,
        cursor,
        limit + 1,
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
    let next = cursor;
    let more = false;
    let n = 0;
    let size = 0;

    for (const r of rows) {
      if (n === limit) {
        more = true;
        break;
      }
      const skipDevice = device !== '' && r.device === device;
      const skipCompact = !skipDevice && latestDocs && this.shouldSkipCompact(r);
      const valBytes = enc.encode(r.value).length;

      if (!skipDevice && !skipCompact && ops.length > 0 && size + valBytes > maxBytes) {
        more = true;
        break;
      }
      next = r.seq;
      n++;
      if (skipDevice || skipCompact) continue;

      size += valBytes;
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
    }

    const upto = more ? next : 0;
    const { purged, topSeq } = this.purgedSince(cursor, upto);
    return {
      ops,
      purged,
      cursor: Math.max(next, topSeq),
      more,
    };
  }

  private shouldSkipCompact(r: {
    seq: number;
    entity: string;
    entity_id: string;
    field: string;
    ts: number;
    device: string;
  }): boolean {
    if (!isCompactField(r.entity, r.field)) return false;
    if (isDocField(r.entity, r.field)) {
      const latest = this.sql
        .exec(
          `SELECT MAX(seq) AS m FROM ops WHERE entity_id = ? AND entity = ? AND field = ? AND device = ?`,
          r.entity_id,
          r.entity,
          r.field,
          r.device,
        )
        .one() as { m: number | null };
      return latest.m !== null && r.seq < latest.m;
    }
    const winner = this.sql
      .exec(`SELECT ts, device FROM scope_fields WHERE entity = ? AND entity_id = ? AND field = ?`, r.entity, r.entity_id, r.field)
      .toArray() as Array<{ ts: number; device: string }>;
    if (winner.length === 0) return false;
    return winner[0].ts !== r.ts || winner[0].device !== r.device;
  }

  purgedSince(afterSeq: number, uptoSeq: number): { purged: PurgedEntity[]; topSeq: number } {
    const rows = (
      uptoSeq > 0
        ? this.sql.exec(
            `SELECT seq, entity, entity_id FROM purges WHERE seq > ? AND seq <= ? ORDER BY seq`,
            afterSeq,
            uptoSeq,
          )
        : this.sql.exec(`SELECT seq, entity, entity_id FROM purges WHERE seq > ? ORDER BY seq`, afterSeq)
    ).toArray() as Array<{ seq: number; entity: string; entity_id: string }>;

    const purged: PurgedEntity[] = [];
    let topSeq = afterSeq;
    for (const r of rows) {
      topSeq = Math.max(topSeq, r.seq);
      purged.push({ entity: r.entity, id: r.entity_id });
    }
    return { purged, topSeq };
  }

  getEntity(entity: string, entityId: string): JsonObject | null {
    const rows = this.sql
      .exec(`SELECT field, value FROM scope_fields WHERE entity = ? AND entity_id = ?`, entity, entityId)
      .toArray() as Array<{ field: string; value: string }>;
    if (rows.length === 0) return null;
    return materializeEntity(entityId, rows);
  }

  listEntities(
    entity: string,
    includeDeleted: boolean,
    match?: { field: string; values: string[] },
  ): JsonObject[] {
    let rows: Array<{ entity_id: string; field: string; value: string }>;
    if (match && match.values.length > 0) {
      const ph = match.values.map(() => '?').join(',');
      const ids = this.sql
        .exec(
          `SELECT DISTINCT entity_id FROM scope_fields WHERE entity = ? AND field = ? AND value IN (${ph})`,
          entity,
          match.field,
          ...match.values,
        )
        .toArray() as Array<{ entity_id: string }>;
      if (ids.length === 0) return [];
      const idPh = ids.map(() => '?').join(',');
      rows = this.sql
        .exec(
          `SELECT entity_id, field, value FROM scope_fields WHERE entity = ? AND entity_id IN (${idPh}) ORDER BY entity_id`,
          entity,
          ...ids.map((r) => r.entity_id),
        )
        .toArray() as Array<{ entity_id: string; field: string; value: string }>;
    } else {
      rows = this.sql
        .exec(`SELECT entity_id, field, value FROM scope_fields WHERE entity = ? ORDER BY entity_id`, entity)
        .toArray() as Array<{ entity_id: string; field: string; value: string }>;
    }

    const grouped = new Map<string, Array<{ field: string; value: string }>>();
    for (const r of rows) {
      let arr = grouped.get(r.entity_id);
      if (!arr) {
        arr = [];
        grouped.set(r.entity_id, arr);
      }
      arr.push({ field: r.field, value: r.value });
    }

    const out: JsonObject[] = [];
    for (const [id, fields] of grouped.entries()) {
      const doc = materializeEntity(id, fields);
      if (!includeDeleted && doc.deleted_at !== undefined && doc.deleted_at !== null) {
        continue;
      }
      out.push(doc);
    }

    out.sort((a, b) => {
      const pa = typeof a.position === 'number' ? a.position : 0;
      const pb = typeof b.position === 'number' ? b.position : 0;
      if (pa !== pb) return pa - pb;
      const ca = typeof a.created_at === 'number' ? a.created_at : 0;
      const cb = typeof b.created_at === 'number' ? b.created_at : 0;
      if (ca !== cb) return ca - cb;
      return String(a.id).localeCompare(String(b.id));
    });
    return out;
  }

  scan(query: ScanQuery): ScanResult {
    const conditions = ['entity = ?', 'field = ?'];
    const bindings: (string | number)[] = [query.entity, query.over];
    if (query.value !== undefined) {
      conditions.push('value = ?');
      bindings.push(query.value);
      if (query.before) {
        conditions.push('rowid < ?');
        bindings.push(query.before.row);
      }
    } else if (query.before) {
      conditions.push('(value, rowid) < (?, ?)');
      bindings.push(query.before.value, query.before.row);
    }
    const order = query.value === undefined ? 'value DESC, rowid DESC' : 'rowid DESC';
    const rows = this.sql
      .exec(`SELECT rowid AS row, entity_id, value FROM scope_fields WHERE ${conditions.join(' AND ')} ORDER BY ${order} LIMIT ?`, ...bindings, query.examine + 1)
      .toArray() as Array<{ row: number; entity_id: string; value: string }>;

    const found: JsonObject[] = [];
    const at: ScanPosition[] = [];
    let examined = 0;
    let last: ScanPosition | null = null;
    for (const { row, entity_id, value } of rows) {
      if (examined === query.examine || found.length === query.limit) return { found, at, examined, next: last };
      examined++;
      last = { value, row };
      const absent = this.pickFields(query.entity, entity_id, query.absent);
      if (query.absent.some((field) => isSet(absent[field]))) continue;
      found.push(this.pickFields(query.entity, entity_id, query.fields));
      at.push(last);
    }
    return { found, at, examined, next: null };
  }

  private pickFields(entity: string, entityId: string, fields: string[]): JsonObject {
    const marks = fields.map(() => '?').join(',');
    const rows = this.sql
      .exec(`SELECT field, value FROM scope_fields WHERE entity = ? AND entity_id = ? AND field IN (${marks})`, entity, entityId, ...fields)
      .toArray() as Array<{ field: string; value: string }>;
    return materializeEntity(entityId, rows);
  }

  history(entity: string, entityId: string, before: number, limit: number): HistoryResult | null {
    if (!PURGEABLE.has(entity)) return null;
    const rows = this.sql
      .exec(
        `SELECT op_id, field, value, ts, device, user_id
         FROM ops WHERE entity_id = ? AND entity = ? ORDER BY ts ASC, seq ASC`,
        entityId,
        entity,
      )
      .toArray() as Array<{
      op_id: string;
      field: string;
      value: string;
      ts: number;
      device: string;
      user_id: string;
    }>;

    if (rows.length === 0) return null;

    // Determine winning value/op per field, and chronologically compute `from` and `lost`.
    const latestWinner = new Map<string, { ts: number; device: string }>();
    for (const r of rows) {
      const cur = latestWinner.get(r.field);
      if (!cur || wins(r.ts, r.device, cur.ts, cur.device)) {
        latestWinner.set(r.field, { ts: r.ts, device: r.device });
      }
    }

    const prevByField = new Map<string, JsonValue>();
    const changeSets: ChangeSet[] = [];
    let activeSet: ChangeSet | null = null;

    for (const r of rows) {
      const to = JSON.parse(r.value) as JsonValue;
      const from = (prevByField.has(r.field) ? prevByField.get(r.field) : null) ?? null;
      const win = latestWinner.get(r.field)!;
      const lost = win.ts !== r.ts || win.device !== r.device;
      if (!lost) prevByField.set(r.field, to);

      if (!activeSet || activeSet.ts !== r.ts || activeSet.device !== r.device) {
        activeSet = { ts: r.ts, device: r.device, userId: r.user_id, changes: [] };
        changeSets.push(activeSet);
      }
      activeSet.changes.push({ opId: r.op_id, field: r.field, from, to, ...(lost ? { lost: true } : {}) });
    }

    const filtered = before > 0 ? changeSets.filter((c) => c.ts < before) : changeSets;
    const more = filtered.length > limit;
    const page = more ? filtered.slice(filtered.length - limit) : filtered;
    return {
      entity,
      id: entityId,
      changeSets: page,
      more,
      ...(more && page.length > 0 ? { before: page[0].ts } : {}),
    };
  }

  purgeEntity(
    userId: string,
    entity: string,
    entityId: string,
    nowMs: number,
  ): { purged: PurgedEntity[]; attachmentIds: string[]; purgeRows: Array<{ seq: number; entity: string; entity_id: string }> } {
    return this.storage.transactionSync(() => {
      if (!PURGEABLE.has(entity)) throw new Error('not purgeable');
      const ent = this.getEntity(entity, entityId);
      if (!ent) throw new Error('not_found');
      if (ent.deleted_at === undefined || ent.deleted_at === null) throw new Error('not_deleted');

      const targets: Array<{ entity: string; id: string }> = [{ entity, id: entityId }];
      const attachmentIds: string[] = [];

      if (entity === 'project') {
        for (const child of ['task', 'section', 'field', 'note', 'rule', 'form']) {
          const children = this.sql
            .exec(`SELECT DISTINCT entity_id FROM scope_fields WHERE entity = ? AND field = 'project_id' AND value = ?`, child, JSON.stringify(entityId))
            .toArray() as Array<{ entity_id: string }>;
          for (const c of children) targets.push({ entity: child, id: c.entity_id });
        }
      }

      // Collect task/note children (comments, attachments, time_entries, reminders)
      for (const t of [...targets]) {
        if (t.entity === 'task' || t.entity === 'note') {
          const linkField = t.entity === 'task' ? 'task_id' : 'note_id';
          for (const dep of ['attachment', 'comment', 'time_entry', 'reminder']) {
            if (t.entity === 'note' && (dep === 'time_entry' || dep === 'reminder')) continue;
            const deps = this.sql
              .exec(`SELECT DISTINCT entity_id FROM scope_fields WHERE entity = ? AND field = ? AND value = ?`, dep, linkField, JSON.stringify(t.id))
              .toArray() as Array<{ entity_id: string }>;
            for (const d of deps) {
              targets.push({ entity: dep, id: d.entity_id });
              if (dep === 'attachment') attachmentIds.push(d.entity_id);
            }
          }
        }
      }

      const purged: PurgedEntity[] = [];
      const purgeRows: Array<{ seq: number; entity: string; entity_id: string }> = [];
      for (const t of targets) {
        this.sql.exec(`DELETE FROM ops WHERE entity = ? AND entity_id = ?`, t.entity, t.id);
        this.sql.exec(`DELETE FROM scope_fields WHERE entity = ? AND entity_id = ?`, t.entity, t.id);
        if (PURGEABLE.has(t.entity)) {
          const seq = this.reserveNextSeq();
          this.sql.exec(
            `INSERT INTO purges(seq, user_id, entity, entity_id, purged_at) VALUES (?, ?, ?, ?, ?)`,
            seq,
            userId,
            t.entity,
            t.id,
            nowMs,
          );
          purged.push({ entity: t.entity, id: t.id });
          purgeRows.push({ seq, entity: t.entity, entity_id: t.id });
        }
      }
      return { purged, attachmentIds, purgeRows };
    });
  }

  emptyTrash(
    userId: string,
    nowMs: number,
  ): { purged: PurgedEntity[]; attachmentIds: string[]; purgeRows: Array<{ seq: number; entity: string; entity_id: string }> } {
    const allPurged: PurgedEntity[] = [];
    const allAttachments: string[] = [];
    const allRows: Array<{ seq: number; entity: string; entity_id: string }> = [];
    for (const entity of ['task', 'note', 'project']) {
      const deleted = this.sql
        .exec(
          `SELECT entity_id FROM scope_fields WHERE entity = ? AND field = 'deleted_at' AND value != 'null'`,
          entity,
        )
        .toArray() as Array<{ entity_id: string }>;
      for (const d of deleted) {
        try {
          const res = this.purgeEntity(userId, entity, d.entity_id, nowMs);
          allPurged.push(...res.purged);
          allAttachments.push(...res.attachmentIds);
          allRows.push(...res.purgeRows);
        } catch {
          // Skip if already removed as part of a purged parent project.
        }
      }
    }
    return { purged: allPurged, attachmentIds: allAttachments, purgeRows: allRows };
  }

  exportAll(): Record<string, JsonObject[]> {
    const rows = this.sql
      .exec(`SELECT entity, entity_id, field, value FROM scope_fields ORDER BY entity, entity_id`)
      .toArray() as Array<{ entity: string; entity_id: string; field: string; value: string }>;

    const byEntity = new Map<string, Map<string, Array<{ field: string; value: string }>>>();
    for (const r of rows) {
      let entMap = byEntity.get(r.entity);
      if (!entMap) {
        entMap = new Map();
        byEntity.set(r.entity, entMap);
      }
      let fArr = entMap.get(r.entity_id);
      if (!fArr) {
        fArr = [];
        entMap.set(r.entity_id, fArr);
      }
      fArr.push({ field: r.field, value: r.value });
    }

    const result: Record<string, JsonObject[]> = {};
    for (const [entity, entMap] of byEntity.entries()) {
      const list: JsonObject[] = [];
      for (const [id, fields] of entMap.entries()) {
        const doc = materializeEntity(id, fields);
        delete doc.body_version;
        list.push(doc);
      }
      result[entity] = list;
    }
    return result;
  }

  extractAndRemoveProject(projectId: string): ExtractedScopeData {
    return this.storage.transactionSync(() => {
      const refs: Array<{ entity: string; entity_id: string }> = [{ entity: 'project', entity_id: projectId }];
      for (const child of ['task', 'section', 'field', 'note', 'rule', 'form']) {
        const rows = this.sql
          .exec(`SELECT DISTINCT entity_id FROM scope_fields WHERE entity = ? AND field = 'project_id' AND value = ?`, child, JSON.stringify(projectId))
          .toArray() as Array<{ entity_id: string }>;
        for (const r of rows) refs.push({ entity: child, entity_id: r.entity_id });
      }
      for (const ref of [...refs]) {
        if (ref.entity === 'task' || ref.entity === 'note') {
          const fk = ref.entity === 'task' ? 'task_id' : 'note_id';
          for (const dep of ['attachment', 'comment', 'time_entry', 'habit_tally']) {
            if (ref.entity === 'note' && dep !== 'attachment' && dep !== 'comment') continue;
            const rows = this.sql
              .exec(`SELECT DISTINCT entity_id FROM scope_fields WHERE entity = ? AND field = ? AND value = ?`, dep, fk, JSON.stringify(ref.entity_id))
              .toArray() as Array<{ entity_id: string }>;
            for (const r of rows) refs.push({ entity: dep, entity_id: r.entity_id });
          }
        }
      }

      const ops: StoredOp[] = [];
      const fields: ExtractedScopeData['fields'] = [];
      const purges: ExtractedScopeData['purges'] = [];

      for (const ref of refs) {
        const opRows = this.sql
          .exec(
            `SELECT seq, op_id, user_id, entity, entity_id, field, value, ts, device, received_at
             FROM ops WHERE entity_id = ? AND entity = ? ORDER BY seq`,
            ref.entity_id,
            ref.entity,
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
          received_at: number;
        }>;
        for (const r of opRows) {
          ops.push({
            seq: r.seq,
            op_id: r.op_id,
            user_id: r.user_id,
            entity: r.entity,
            entity_id: r.entity_id,
            field: r.field,
            value_json: r.value,
            ts: r.ts,
            device: r.device,
            received_at: r.received_at,
          });
        }
        const fRows = this.sql
          .exec(
            `SELECT entity, entity_id, field, value, ts, device FROM scope_fields WHERE entity = ? AND entity_id = ?`,
            ref.entity,
            ref.entity_id,
          )
          .toArray() as ExtractedScopeData['fields'];
        fields.push(...fRows);

        const pRows = this.sql
          .exec(
            `SELECT seq, user_id, entity, entity_id, purged_at FROM purges WHERE entity_id = ? AND entity = ?`,
            ref.entity_id,
            ref.entity,
          )
          .toArray() as ExtractedScopeData['purges'];
        purges.push(...pRows);

        this.sql.exec(`DELETE FROM ops WHERE entity_id = ? AND entity = ?`, ref.entity_id, ref.entity);
        this.sql.exec(`DELETE FROM scope_fields WHERE entity = ? AND entity_id = ?`, ref.entity, ref.entity_id);
        this.sql.exec(`DELETE FROM purges WHERE entity_id = ? AND entity = ?`, ref.entity_id, ref.entity);
      }

      ops.sort((a, b) => a.seq - b.seq);
      return { ops, fields, purges };
    });
  }

  importExtracted(data: ExtractedScopeData): number {
    return this.storage.transactionSync(() => {
      for (const op of data.ops) {
        this.sql.exec(
          `INSERT OR IGNORE INTO ops(user_id, op_id, entity, entity_id, field, value, ts, device, received_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          op.user_id,
          op.op_id,
          op.entity,
          op.entity_id,
          op.field,
          op.value_json,
          op.ts,
          op.device,
          op.received_at,
        );
      }
      for (const f of data.fields) {
        this.sql.exec(
          `INSERT INTO scope_fields(entity, entity_id, field, value, ts, device)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(entity, entity_id, field) DO UPDATE SET
             value = excluded.value,
             ts = excluded.ts,
             device = excluded.device
           WHERE excluded.ts > scope_fields.ts
              OR (excluded.ts = scope_fields.ts AND excluded.device > scope_fields.device)`,
          f.entity,
          f.entity_id,
          f.field,
          f.value,
          f.ts,
          f.device,
        );
      }
      for (const p of data.purges) {
        const seq = this.reserveNextSeq();
        this.sql.exec(
          `INSERT OR IGNORE INTO purges(seq, user_id, entity, entity_id, purged_at) VALUES (?, ?, ?, ?, ?)`,
          seq,
          p.user_id,
          p.entity,
          p.entity_id,
          p.purged_at,
        );
      }
      return this.getMaxSeq();
    });
  }
}

export const isSet = (value: JsonValue | undefined) => value !== undefined && value !== null && value !== false;

export function materializeEntity(id: string, fields: Array<{ field: string; value: string }>): JsonObject {
  const doc: JsonObject = { id };
  for (const f of fields) {
    const val = JSON.parse(f.value) as JsonValue;
    if (f.field.startsWith('fields.')) {
      const defId = f.field.slice(7);
      const map = ((doc.fields as Record<string, JsonValue> | undefined) ?? {});
      map[defId] = val;
      doc.fields = map as JsonValue;
      continue;
    }
    if (f.field.startsWith('appends.')) {
      const appId = f.field.slice(8);
      const map = ((doc.appends as Record<string, JsonValue> | undefined) ?? {});
      map[appId] = val;
      doc.appends = map as JsonValue;
      continue;
    }
    if (f.field.startsWith('reactions.')) {
      const accId = f.field.slice(10);
      const map = ((doc.reactions as Record<string, JsonValue> | undefined) ?? {});
      map[accId] = val;
      doc.reactions = map as JsonValue;
      continue;
    }
    doc[f.field] = val;
  }
  return doc;
}
