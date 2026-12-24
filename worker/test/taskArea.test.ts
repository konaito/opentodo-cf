import { describe, expect, it } from 'vitest';
import vectors from '../../web/src/lib/taskArea.vectors.json';
import { areaIndex, areaOfTask, placementOf, withArea, withProject, type AreaProject, type AreaTask } from '../src/agents/taskArea.ts';

const index = areaIndex(vectors.projects);

describe('the area of a task, as the app reads it', () => {
  it.each(vectors.read)('reads: $name', ({ task, project, area }) => {
    expect(placementOf(task, index)).toEqual({ project, area });
    expect(areaOfTask(task, index, () => undefined)).toBe(area);
  });

  it.each(vectors.subtasks)('a subtask: $name', ({ tasks, area }) => {
    const rows = tasks as Record<string, AreaTask>;
    expect(areaOfTask(rows.t, index, (id) => rows[id])).toBe(area);
  });

  it.each(vectors.choose_area)('chooses an area: $name', ({ task, choose, write }) => {
    expect(withArea(task, choose, index)).toEqual(write);
  });

  it.each(vectors.choose_project)('chooses a project: $name', ({ task, choose, write }) => {
    expect(withProject(task, choose, index)).toEqual(write);
  });
});

describe('projects whose parents form a circle', () => {
  const circle = (clocks: Record<string, { ts: number; device: string } | undefined>, area = 'b'): AreaProject[] =>
    [['a', 'c'], ['b', 'a'], ['c', 'b']].map(([id, parent_id]) => ({ id, parent_id, flow_mode: id === area ? 'area' : '', parent_clock: clocks[id] }));

  it('puts the one moved last at the top level, whatever the order', () => {
    const projects = circle({ a: { ts: 1, device: 'x' }, b: { ts: 3, device: 'x' }, c: { ts: 2, device: 'x' } });
    for (const order of [projects, [...projects].reverse()]) expect(Object.fromEntries(areaIndex(order))).toEqual({ a: 'b', b: 'b', c: 'b' });
  });

  it('decides a tie by the device, then by the id', () => {
    const same = { ts: 1, device: 'x' };
    expect(areaIndex(circle({ a: same, b: { ts: 1, device: 'y' }, c: same })).get('a')).toBe('b');
    expect(areaIndex(circle({ a: same, b: same, c: same })).get('a')).toBeNull();
    expect(areaIndex(circle({ a: same, b: same, c: same }, 'c')).get('a')).toBe('c');
  });

  it('reads a project that is its own parent as top-level', () => {
    expect(areaIndex([{ id: 'a', parent_id: 'a', flow_mode: 'area' }]).get('a')).toBe('a');
  });
});
