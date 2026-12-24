// @vitest-environment happy-dom
// Changing the flow asks first when tasks would leave the area they are linked to
// (OpenSpec change task-areas, web-app "Changing an area's flow asks first").
import 'fake-indexeddb/auto'
import { beforeEach, expect, it } from 'vitest'
import { db, useDatabase } from '../../lib/db'
import { createProject, createTask, resetDeviceId, updateTask } from '../../lib/ops'
import { ActionMenu } from '../../ui'
import { click, render, waitFor } from '../../ui/test-utils'
import { projectFlowItem, projectFlowPicker } from './flowMenu'

let n = 0
beforeEach(() => {
  useDatabase(`flow-area-${Date.now()}-${n++}`)
  resetDeviceId()
  document.body.innerHTML = ''
})

async function seed(linked: number) {
  const site = await createProject({ name: 'Website' })
  const sales = await createProject({ name: 'Sales', flow_mode: 'area' })
  await createTask({ title: 'Only here', project_id: sales })
  for (let i = 0; i < linked; i++) {
    const id = await createTask({ title: `Quote ${i}`, project_id: site })
    await updateTask(id, { area_id: sales })
    if (i === 0) await createTask({ title: 'Check', project_id: site, parent_id: id })
  }
  return { site, sales }
}
const flowOf = async (id: string) => (await db.projects.get(id))!.flow_mode
async function choose(id: string, flow: string) {
  const project = (await db.projects.get(id))!
  const r = await render(<ActionMenu label="Actions" groups={[{ items: [projectFlowItem(project, { mode: 'companion', canEdit: true })!] }]} />)
  await click(document.querySelector<HTMLElement>('button[aria-label="Actions"]')!)
  await click(document.querySelector<HTMLElement>('[data-action="flow"]')!)
  await click(document.querySelector<HTMLElement>(`[data-action="flow-${flow}"]`)!)
  return r
}
const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"], [role="dialog"]')

it('names how many tasks leave, writes nothing until confirmed, and leaves area_id alone', async () => {
  const { sales } = await seed(2)
  const before = (await db.tasks.toArray()).map((task) => [task.id, task.area_id])
  const r = await choose(sales, 'parallel')
  await waitFor(() => !!dialog()?.textContent?.includes('2 tasks'), 'the question with its count')
  expect(await flowOf(sales)).toBe('area')
  await click([...dialog()!.querySelectorAll('button')].at(-1)!)
  await waitFor(async () => (await flowOf(sales)) === 'parallel', 'the flow')
  expect((await db.tasks.toArray()).map((task) => [task.id, task.area_id])).toEqual(before)
  await r.unmount()
})

it('changes at once when no task leaves an area', async () => {
  const { sales } = await seed(0)
  const r = await choose(sales, 'parallel')
  await waitFor(async () => (await flowOf(sales)) === 'parallel', 'the flow')
  expect(dialog()).toBeNull()
  await r.unmount()
})

it('asks too when a project whose tasks have an area becomes an area, from the palette', async () => {
  const { site } = await seed(1)
  const picker = projectFlowPicker((await db.projects.get(site))!)
  const question = await picker.onPick({ flow: 'area', label: 'Area', description: '' })
  expect(question).toMatchObject({ tone: 'default' })
  expect(await flowOf(site)).not.toBe('area')
})
