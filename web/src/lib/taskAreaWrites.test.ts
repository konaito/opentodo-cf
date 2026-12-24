import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, useDatabase } from './db'
import { duplicateTask } from './duplicate'
import { moveTask } from './move'
import { createProject, createSubtask, createTask, deleteProject, deleteTask, readAreaIndex, resetDeviceId, restoreProject, restoreTask, setRecurrence, setTaskCompleted, updateTask } from './ops'
import { occurrenceId } from './ids'
import { recordsOf } from './recurring'
import { planCarry, planDetach } from './seriesPlan'
import { planSplit } from './seriesSplit'
import { areaOfTask } from './taskArea'
import { duplicateProject } from './templates'
import type { Task } from './types'
import { undoBatch } from './undo'
import { areaUndoable, moveManyUndoable, moveUndoable, parentUndoable } from './undoActions'

let n = 0
let project = ''
let project2 = ''
let sales = ''
let finance = ''
let ledger = ''

beforeEach(async () => {
  useDatabase(`task-area-writes-${Date.now()}-${n++}`)
  resetDeviceId()
  project = await createProject({ name: 'Website' })
  project2 = await createProject({ name: 'Launch' })
  sales = await createProject({ name: 'Sales', flow_mode: 'area' })
  finance = await createProject({ name: 'Finance', flow_mode: 'area' })
  ledger = await createProject({ name: 'Ledger', parent_id: finance })
})

const place = async (id: string) => {
  const task = (await db.tasks.get(id))!
  return [task.project_id, task.area_id ?? null]
}
const both = async (fields: Partial<Parameters<typeof createTask>[0]> = {}) => {
  const id = await createTask({ title: 'Send the estimate', project_id: project, ...fields })
  await areaUndoable(id, sales, 'Sales')
  return id
}
const share = (id: string) => db.memberships.put({ projectId: id, ownerId: 'me', role: 'owner', members: [
  { userId: 'me', name: 'Me', email: 'me@example.com', role: 'owner' }, { userId: 'ann', name: 'Ann', email: 'ann@example.com', role: 'editor' },
] })
const opsSince = async (seq: number) => (await db.outbox.toArray()).slice(seq)

describe('choosing the area', () => {
  it('links a task of a project, and none leaves the project', async () => {
    const id = await createTask({ title: 'Send the estimate', project_id: project })
    const before = await db.outbox.count()
    await areaUndoable(id, sales, 'Sales')
    expect(await place(id)).toEqual([project, sales])
    expect((await opsSince(before)).map((o) => o.field)).toEqual(['area_id'])
    await areaUndoable(id, null, '')
    expect(await place(id)).toEqual([project, null])
  })

  it('moves a task that is only in an area, and none keeps its date', async () => {
    const id = await createTask({ title: 'Call back', project_id: sales, due: { date: '2027-01-05' } })
    await areaUndoable(id, finance, 'Finance')
    expect(await place(id)).toEqual([finance, null])
    await areaUndoable(id, null, '')
    expect(await place(id)).toEqual([null, null])
    expect((await db.tasks.get(id))!.due).toEqual({ date: '2027-01-05' })
  })

  it('is one step of undo', async () => {
    const id = await createTask({ title: 'Call back', project_id: project })
    const { entry } = await areaUndoable(id, sales, 'Sales')
    await undoBatch(entry!.id)
    expect(await place(id)).toEqual([project, null])
  })
})

describe('moving a task', () => {
  it('a task that is only in an area stays in it when it gets a project, in one batch', async () => {
    const id = await createTask({ title: 'Call back', project_id: sales })
    const before = await db.outbox.count()
    const { entry } = await moveUndoable(id, project, 'Website')
    expect(await place(id)).toEqual([project, sales])
    const ops = await opsSince(before)
    expect(ops.map((o) => o.field).sort()).toEqual(['area_id', 'project_id'])
    expect(new Set(ops.map((o) => o.ts)).size).toBe(1)
    await undoBatch(entry!.id)
    expect(await place(id)).toEqual([sales, null])
  })

  it('from below an area the task stays in that area', async () => {
    const id = await createTask({ title: 'Close the month', project_id: ledger })
    await updateTask(id, { project_id: project })
    expect(await place(id)).toEqual([project, finance])
  })

  it('to another project, to an area, below one and to the Inbox', async () => {
    const id = await both()
    await moveUndoable(id, project2, 'Launch')
    expect(await place(id)).toEqual([project2, sales])
    await moveUndoable(id, finance, 'Finance')
    expect(await place(id)).toEqual([finance, null])
    await moveUndoable(id, project, 'Website')
    expect(await place(id)).toEqual([project, finance])
    await moveUndoable(id, ledger, 'Ledger')
    expect(await place(id)).toEqual([ledger, null])
    const other = await both()
    await moveManyUndoable([other], null, 'Inbox')
    expect(await place(other)).toEqual([null, null])
  })

  it('a task of a project without an area writes no area_id', async () => {
    const id = await createTask({ title: 'Call back', project_id: project })
    const before = await db.outbox.count()
    await moveUndoable(id, project2, 'Launch')
    expect((await opsSince(before)).map((o) => o.field)).toEqual(['project_id'])
  })

  it('to a shared project and back keeps the area on the copy, and not on its subtasks', async () => {
    await share(project2)
    const id = await both()
    await createSubtask(id, 'Check the price')
    const copy = await updateTask(id, { project_id: project2 })
    expect(copy).not.toBe(id)
    expect(await place(copy)).toEqual([project2, sales])
    const sub = (await db.tasks.toArray()).find((x) => x.parent_id === copy)!
    expect(sub.area_id ?? null).toBeNull()
    const back = await updateTask(copy, { project_id: project })
    expect(await place(back)).toEqual([project, sales])
  })

  it('a task only in an area keeps it in a shared project', async () => {
    await share(project2)
    const id = await createTask({ title: 'Call back', project_id: sales })
    const { newId } = await moveUndoable(id, project2, 'Launch')
    expect(await place(newId)).toEqual([project2, sales])
  })
})

describe('a link that is not read now', () => {
  it('stays while the area is archived, through a move and a drag to the top level', async () => {
    const id = await both()
    await db.projects.update(sales, { archived: true })
    await moveUndoable(id, project2, 'Launch')
    await parentUndoable(id, null)
    expect((await db.tasks.get(id))!.area_id).toBe(sales)
    await db.projects.update(sales, { archived: false })
    expect(await place(id)).toEqual([project2, sales])
  })
})

describe('copies', () => {
  it('Duplicate keeps the project and the area', async () => {
    const id = await both()
    await createSubtask(id, 'Check the price')
    const copy = await duplicateTask(id)
    expect(await place(copy)).toEqual([project, sales])
    const sub = (await db.tasks.toArray()).find((x) => x.parent_id === copy)!
    expect(sub.area_id ?? null).toBeNull()
  })

  it('duplicating a project keeps the areas of its tasks', async () => {
    await both()
    const copy = await duplicateProject(project)
    const [task] = await db.tasks.where('project_id').equals(copy).toArray()
    expect(task.area_id).toBe(sales)
  })
})

describe('subtasks', () => {
  it.each(['menu', 'drag'])('made a task of its own, a subtask keeps the area it was in (%s)', async (how) => {
    const id = await both()
    const sub = await createSubtask(id, 'Check the price')
    if (how === 'menu') await parentUndoable(sub, null)
    else await moveTask(sub, { parent_id: null, at: 'bottom' })
    expect((await db.tasks.get(sub))!.parent_id).toBeNull()
    expect(await place(sub)).toEqual([project, sales])
  })

  it('below an area it writes no link', async () => {
    const id = await createTask({ title: 'Close the month', project_id: ledger })
    const sub = await createSubtask(id, 'Check the totals')
    await parentUndoable(sub, null)
    expect(await place(sub)).toEqual([ledger, null])
  })

  it('moved to another project without its parent, it keeps the area', async () => {
    const id = await both()
    const sub = await createSubtask(id, 'Check the price')
    await updateTask(sub, { project_id: project2 })
    expect((await db.tasks.get(sub))!.parent_id).toBeNull()
    expect(await place(sub)).toEqual([project2, sales])
  })

  it.each(['menu', 'drag'])('a task made a subtask gives up its own link (%s)', async (how) => {
    const parent = await createTask({ title: 'Plan the offer', project_id: project })
    const id = await both()
    if (how === 'menu') await parentUndoable(id, parent)
    else await moveTask(id, { parent_id: parent, at: 'bottom' })
    expect(await place(id)).toEqual([project, null])
  })
})

describe('repeating tasks', () => {
  const series = async () => {
    const id = await both({ due: { date: '2027-01-04' } })
    await setRecurrence(id, 'every month')
    return id
  }
  const records = async (id: string): Promise<Task[]> => recordsOf(id, await db.tasks.toArray()).map((r) => r.task)

  it('the record and the next occurrence are in both', async () => {
    const id = await series()
    await setTaskCompleted(id, true)
    const [done] = await records(id)
    expect(done.completed_at).not.toBeNull()
    expect(await place(done.id)).toEqual([project, sales])
    expect((await db.tasks.get(id))!.due!.date > '2027-01-04').toBe(true)
    expect(await place(id)).toEqual([project, sales])
  })

  it('a split, a detached copy and an edit of every occurrence carry the area', async () => {
    const row = (await db.tasks.get(await series()))!
    const split = planSplit(row, '2027-02-04', { title: 'Send the new estimate' }, [row], 1, '2027-01-01')!
    expect(split.changes.map((c) => c.patch.area_id)).toContain(sales)
    expect(planDetach(row, 1, '2027-01-01')!.changes.map((c) => c.patch.area_id)).toContain(sales)
    const record = { ...row, id: '', recurrence: null, series_id: row.id, occurrence_date: '2027-01-04' } as Task
    record.id = occurrenceId(row.id, '2027-01-04')
    expect(planCarry(row, { area_id: finance }, [record])).toEqual([{ entity: 'task', entityId: record.id, patch: { area_id: finance } }])
  })
})

describe('deleting and restoring', () => {
  it('an area takes the tasks that are only in it, writes to no task, and comes back with them', async () => {
    const linked = await both()
    const only = await createTask({ title: 'Call back', project_id: sales })
    const before = await db.outbox.count()
    await deleteProject(sales)
    await restoreProject(sales)
    expect((await opsSince(before)).filter((o) => o.entity === 'task')).toEqual([])
    expect(await place(linked)).toEqual([project, sales])
    expect(await place(only)).toEqual([sales, null])
  })

  it('a subtask stays in the area of its completed parent, and restored without its parent it reads its own', async () => {
    const id = await both()
    const sub = await createSubtask(id, 'Check the price')
    const area = async () => areaOfTask((await db.tasks.get(sub))!, await readAreaIndex(), (x) => rows.get(x))
    let rows = new Map((await db.tasks.toArray()).map((x) => [x.id, x]))
    await db.tasks.update(id, { completed_at: 1 })
    rows = new Map((await db.tasks.toArray()).map((x) => [x.id, x]))
    expect(await area()).toBe(sales)
    await deleteTask(id)
    await restoreTask(sub)
    rows = new Map((await db.tasks.toArray()).map((x) => [x.id, x]))
    expect((await db.tasks.get(sub))!.parent_id).toBeNull()
    expect(await area()).toBeNull()
  })

  it('a task restored after its project is gone goes back to its area', async () => {
    const id = await both()
    await deleteTask(id)
    await deleteProject(project)
    await restoreTask(id)
    expect(await place(id)).toEqual([sales, null])
  })

  it('deleting a shared project leaves copies of its open tasks in their areas', async () => {
    await share(project)
    const linked = await both()
    const plain = await createTask({ title: 'Ask about the date', project_id: project })
    await deleteProject(project)
    const live = (await db.tasks.toArray()).filter((x) => !x.deleted_at)
    expect(live.map((x) => x.id)).not.toContain(linked)
    expect(live.map((x) => x.id)).not.toContain(plain)
    expect(live.map((x) => [x.title, x.project_id, x.area_id ?? null]).sort()).toEqual([['Ask about the date', null, null], ['Send the estimate', sales, null]])
  })
})
