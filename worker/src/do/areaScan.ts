import type { JsonObject } from '../types.ts';
import { isSet, materializeEntity } from './scopeStorage.ts';

const MAX_NESTING = 64;
export const MAX_CLIMB = MAX_NESTING + 1;
const FROM_NEWEST = Number.MAX_SAFE_INTEGER;
const PLACE = ['project_id', 'area_id', 'parent_id', 'deleted_at'];
export const AREA_LEG = '~';

export interface ScopedClock {
  ts: number;
  device: string;
}

export interface Looked {
  id: string;
  doc: JsonObject | null;
  clock?: ScopedClock;
}

export interface AreaStep {
  under: string;
  row: number;
}

export interface AreaPosition {
  leg: string;
  path: AreaStep[];
}

export interface AreaScanQuery {
  projects: string[];
  area?: string;
  before?: AreaPosition;
  examine: number;
  limit: number;
  absent: string[];
  fields: string[];
}

export interface AreaScanResult {
  found: Array<{ task: JsonObject; above: JsonObject[] }>;
  at: AreaPosition[];
  examined: number;
  next: AreaPosition | null;
}

interface Leg {
  key: string;
  over: 'project_id' | 'area_id';
  value: string;
}

const isGone = (doc: JsonObject) => isSet(doc.deleted_at) || isSet(doc.archived);

export class AreaScan {
  constructor(private readonly sql: SqlStorage) {}

  scan(query: AreaScanQuery): AreaScanResult {
    const legs: Leg[] = [...query.projects].sort().map((id) => ({ key: id, over: 'project_id', value: id }));
    if (query.area !== undefined) legs.push({ key: AREA_LEG, over: 'area_id', value: query.area });
    const result: AreaScanResult = { found: [], at: [], examined: 0, next: null };
    const { before } = query;
    for (const leg of legs) {
      if (before && leg.key < before.leg) continue;
      const next = this.scanLeg(leg, before?.leg === leg.key ? before.path : [], query, result);
      if (next) return { ...result, next: { leg: leg.key, path: next } };
    }
    return result;
  }

  private scanLeg(leg: Leg, from: AreaStep[], query: AreaScanQuery, result: AreaScanResult): AreaStep[] | null {
    const { path, above } = this.resume(leg, from);
    const fields = [...new Set([...query.fields, ...query.absent, ...PLACE])];
    while (path.length > 0) {
      const step = path[path.length - 1];
      const isRoot = path.length === 1;
      const next = this.newestBefore(isRoot ? leg.over : 'parent_id', step);
      if (!next) {
        path.pop();
        above.shift();
        continue;
      }
      if (result.examined === query.examine || result.found.length === query.limit) return path;
      result.examined++;
      step.row = next.row;
      const task = this.pick('task', next.entity_id, fields)?.doc;
      if (!task || isGone(task)) continue;
      if (isRoot ? leg.over === 'area_id' && this.hasParent(task) : leg.over === 'project_id' && task.project_id === leg.value) continue;
      const chain = [...above];
      if (path.length < MAX_NESTING) {
        path.push({ under: next.entity_id, row: FROM_NEWEST });
        above.unshift({ id: task.id, project_id: task.project_id ?? null, area_id: task.area_id ?? null, parent_id: task.parent_id ?? null });
      }
      if (query.absent.some((field) => isSet(task[field]))) continue;
      result.found.push({ task, above: chain });
      result.at.push({ leg: leg.key, path: path.map((kept) => ({ ...kept })) });
    }
    return null;
  }

  private resume(leg: Leg, from: AreaStep[]): { path: AreaStep[]; above: JsonObject[] } {
    const path: AreaStep[] = [{ under: leg.value, row: from[0]?.row ?? FROM_NEWEST }];
    const above: JsonObject[] = [];
    for (const step of from.slice(1, MAX_NESTING)) {
      const doc = this.pick('task', step.under, PLACE)?.doc;
      const isInPlace = doc && !isGone(doc) && doc[path.length === 1 ? leg.over : 'parent_id'] === path[path.length - 1].under;
      if (!isInPlace) break;
      path.push({ ...step });
      above.unshift(doc);
    }
    return { path, above };
  }

  private newestBefore(field: string, { under, row }: AreaStep): { row: number; entity_id: string } | undefined {
    return this.sql
      .exec(`SELECT rowid AS row, entity_id FROM scope_fields WHERE entity = 'task' AND field = ? AND value = ? AND rowid < ? ORDER BY rowid DESC LIMIT 1`, field, JSON.stringify(under), row)
      .toArray()[0] as { row: number; entity_id: string } | undefined;
  }

  private hasParent(task: JsonObject): boolean {
    if (typeof task.parent_id !== 'string') return false;
    const parent = this.pick('task', task.parent_id, ['deleted_at']);
    return parent !== null && !isGone(parent.doc);
  }

  withParents(entity: string, ids: string[], fields: string[], max: number): Looked[] {
    const looked = new Map<string, Looked>();
    for (const start of ids) {
      let id: unknown = start;
      for (let level = 0; level < MAX_CLIMB && typeof id === 'string'; level++) {
        let row = looked.get(id);
        if (!row) {
          if (looked.size === max) return [...looked.values()];
          const picked = this.pick(entity, id, [...fields, 'parent_id']);
          row = picked ? { id, ...picked } : { id, doc: null };
          looked.set(id, row);
        }
        id = row.doc && !isGone(row.doc) ? row.doc.parent_id : null;
      }
    }
    return [...looked.values()];
  }

  projectsBelow(id: string, levels: number, max: number): string[] | null {
    const looked = new Set([id]);
    const live = new Map([[id, 0]]);
    for (const [parent, level] of live) {
      if (level === levels) break;
      const rows = this.sql
        .exec(`SELECT entity_id FROM scope_fields WHERE entity = 'project' AND field = 'parent_id' AND value = ? LIMIT ?`, JSON.stringify(parent), max + 1)
        .toArray() as Array<{ entity_id: string }>;
      for (const { entity_id } of rows) {
        if (looked.has(entity_id)) continue;
        if (looked.size > max) return null;
        looked.add(entity_id);
        const project = this.pick('project', entity_id, ['deleted_at', 'archived']);
        if (project && !isGone(project.doc)) live.set(entity_id, level + 1);
      }
    }
    return [...live.keys()].slice(1);
  }

  private pick(entity: string, id: string, fields: string[]): { doc: JsonObject; clock?: ScopedClock } | null {
    const marks = fields.map(() => '?').join(',');
    const rows = this.sql
      .exec(`SELECT field, value, ts, device FROM scope_fields WHERE entity = ? AND entity_id = ? AND field IN (${marks})`, entity, id, ...fields)
      .toArray() as Array<{ field: string; value: string; ts: number; device: string }>;
    if (rows.length === 0 && this.sql.exec(`SELECT 1 FROM scope_fields WHERE entity = ? AND entity_id = ? LIMIT 1`, entity, id).toArray().length === 0) return null;
    const parent = rows.find((row) => row.field === 'parent_id');
    return { doc: materializeEntity(id, rows), ...(parent ? { clock: { ts: parent.ts, device: parent.device } } : {}) };
  }
}
