// @vitest-environment happy-dom
// The Area of a task in its panel and on its page (OpenSpec change task-areas, web-app
// "A task's area in its details").
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db } from '../../lib/db'
import { createProject, createTask, updateTask } from '../../lib/ops'
import type { Task } from '../../lib/types'
import { undoBatch } from '../../lib/undo'
import { click, flush, render } from '../../ui/test-utils'
import { undoCount, undoEntry } from '../../test/undoEntry'
import { TaskFacts } from './TaskFacts'
import { open, setupTaskDetailTests, waitFor } from './taskDetail.testkit'

setupTaskDetailTests()

const place = async (id: string) => {
  const task = await db.tasks.get(id)
  return { project: task!.project_id ?? null, area: task!.area_id ?? null }
}
const parts = (root: ParentNode) => [...root.querySelectorAll('[data-facet="where"] [data-part]')].map((el) => el.getAttribute('data-part'))
const optionKeys = () => [...document.querySelectorAll('[data-facet-editor] [role="option"]')].map((o) => o.textContent)

async function seed() {
  const site = await createProject({ name: 'Website' })
  const sales = await createProject({ name: 'Sales', flow_mode: 'area' })
  const legal = await createProject({ name: 'Legal', flow_mode: 'area' })
  const offers = await createProject({ name: 'Offers', parent_id: sales })
  return { site, sales, legal, offers }
}

describe('the Area part of the panel', () => {
  it('a task of a project gets an area from Add and stays in its project; None takes only the area away', async () => {
    const { site, sales } = await seed()
    const id = await createTask({ title: 'Send the quote', project_id: site })
    const view = await open(id)
    expect(parts(view.container)).toEqual(['project'])
    await view.add('Area')
    await waitFor(() => optionKeys().length === 3, 'the areas')
    expect(optionKeys()).toEqual(['No area', 'Sales', 'Legal'])
    await view.pick('area', 'Sales')
    await waitFor(async () => (await place(id)).area !== null, 'the area')
    expect(await place(id)).toEqual({ project: site, area: sales })
    expect(parts(view.container)).toEqual(['area', 'project'])
    await waitFor(() => !view.editor(), 'the editor closed')
    await click(view.valueButton('area'))
    await view.pick('area', 'No area')
    await waitFor(async () => (await place(id)).area === null, 'no area')
    await waitFor(() => !view.row('area'), 'the part gone')
    expect(await place(id)).toEqual({ project: site, area: null })
    await view.unmount()
  })

  it('a task only in an area: its project is chosen and taken away with one step each, and the area stays', async () => {
    const { site, sales } = await seed()
    const id = await createTask({ title: 'Call back', project_id: sales })
    const view = await open(id)
    expect(parts(view.container)).toEqual(['area', 'project'])
    await click(view.valueButton('project'))
    await waitFor(() => optionKeys().length > 1, 'the projects')
    expect(optionKeys().some((o) => o?.startsWith('Sales') && !o.includes('Offers'))).toBe(false)
    expect(optionKeys().some((o) => o?.includes('Offers'))).toBe(true)
    const entries = await db.assistantUndo.count()
    await view.pick('project', 'Website')
    await flush()
    await waitFor(async () => (await place(id)).project === site, 'the project')
    expect(await place(id)).toEqual({ project: site, area: sales })
    await undoCount(entries + 1)
    await waitFor(() => !view.editor(), 'the editor closed')
    await click(view.valueButton('project'))
    await view.pick('project', 'No project')
    await waitFor(async () => (await place(id)).project === sales, 'back in the area only')
    expect(await place(id)).toEqual({ project: sales, area: null })
    await undoCount(entries + 2)
    await undoBatch((await undoEntry()).id)
    expect(await place(id)).toEqual({ project: site, area: sales })
    await view.unmount()
  })

  it('a subtask shows its parent’s area as text, with nothing to choose', async () => {
    const { site, sales } = await seed()
    const parent = await createTask({ title: 'Quote', project_id: site })
    await updateTask(parent, { area_id: sales })
    const id = await createTask({ title: 'Check the price', project_id: site, parent_id: parent })
    const view = await open(id)
    await waitFor(() => !!view.row('area'), 'the area')
    expect(view.row('area').tagName).toBe('SPAN')
    await view.unmount()
  })

  it('without an area to choose, Add does not offer one', async () => {
    const id = await createTask({ title: 'Plain' })
    const view = await open(id)
    expect((await view.addItems()).some((i) => i.textContent === 'Area')).toBe(false)
    await view.unmount()
  })
})

describe('the Area row of the page', () => {
  it('comes before Project; a task only in an area has no Project row', async () => {
    const { site, sales } = await seed()
    const id = await createTask({ title: 'Send the quote', project_id: site })
    await updateTask(id, { area_id: sales })
    const facts = async (task: Task) => {
      const projects = await db.projects.toArray()
      const r = await render(<TaskFacts task={task} readOnly={false} projects={projects} labelMap={new Map()} childCount={0} />)
      await waitFor(() => !!r.container.querySelector('[data-fact="area"]'), 'the Area row')
      const rows = [...r.container.querySelectorAll('[data-fact-group="where"] [data-fact]')].map((el) => el.getAttribute('data-fact'))
      await r.unmount()
      return rows
    }
    expect(await facts((await db.tasks.get(id))!)).toEqual(['area', 'project'])
    const only = await createTask({ title: 'Call back', project_id: sales })
    expect(await facts((await db.tasks.get(only))!)).toEqual(['area'])
  })
})
