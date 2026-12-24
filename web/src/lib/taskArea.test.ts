import { describe, expect, it } from 'vitest'
import { areaIndex, areaOfTask, placementOf, withArea, withProject, type AreaFields, type AreaProject, type AreaTask } from './taskArea'
import vectors from './taskArea.vectors.json'

const index = areaIndex(vectors.projects as AreaProject[])

describe('the area of a task', () => {
  it.each(vectors.read)('$name', ({ task, project, area }) => {
    expect(placementOf(task as AreaFields, index)).toEqual({ project, area })
    expect(areaOfTask(task as AreaFields, index, () => undefined)).toBe(area)
  })

  it.each(vectors.subtasks)('a subtask: $name', ({ tasks, area }) => {
    const rows = tasks as unknown as Record<string, AreaTask>
    expect(areaOfTask(rows.t, index, (id) => rows[id])).toBe(area)
  })

  it.each(vectors.choose_area)('choosing an area: $name', ({ task, choose, write }) => {
    expect(withArea(task, choose, index)).toEqual(write)
  })

  it.each(vectors.choose_project)('choosing a project: $name', ({ task, choose, write }) => {
    expect(withProject(task, choose, index)).toEqual(write)
  })
})
