// @vitest-environment happy-dom
// No menu offers a pin (OpenSpec change areas-sidebar D5), and the pins that the API,
// routines and older clients write are still stored as before: one preference op (plus
// the flag for a saved filter), and no project op for a shared project.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../lib/db'
import { setFavourite } from '../lib/favourites'
import { resetDeviceId } from '../lib/ops'
import type { Label, Project, View } from '../lib/types'
import { click, render, waitFor } from '../ui/test-utils'
import { LabelMenu, LabelsView } from './LabelsView'
import { ProjectHeader } from './ProjectHeader'
import { resetPanel } from './panel'
import { ViewMenu } from './ViewsView'

const project = { id: 'home', name: 'Home', color: '#22c55e', position: 1, archived: false, parent_id: null, created_at: 0, deleted_at: null, _clock: {} } as unknown as Project
const label = { id: 'errand', name: 'errand', color: '#f97316', position: 1, created_at: 0, deleted_at: null, _clock: {} } as unknown as Label
const view = { id: 'v1', name: 'Waiting', kind: 'list', query: 'p1', panels: [], pinned: false, position: 1, created_at: 0, deleted_at: null, _clock: {} } as unknown as View

beforeEach(async () => {
  await db.delete()
  await db.open()
  resetDeviceId()
  resetPanel()
  await db.projects.put(project)
  await db.labels.put(label)
  await db.views.put(view)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
})
afterEach(() => { vi.unstubAllGlobals(); resetPanel() })

const ops = async () => (await db.outbox.toArray()).map((o) => `${o.entity}.${o.field}=${JSON.stringify(o.value)}`).sort()

async function actionsOf(root: ParentNode, name: string) {
  await waitFor(() => !!root.querySelector(`button[aria-label="${name}"]`), 'the menu button')
  await click(root.querySelector(`button[aria-label="${name}"]`)!)
  await waitFor(() => !!document.querySelector('[data-action="rename"]'), 'the menu')
  return [...document.querySelectorAll('[data-action]')].map((e) => e.getAttribute('data-action'))
}

describe('no menu pins to the sidebar', () => {
  it.each([
    ['the project header', () => <ProjectHeader project={project} />, 'Project menu'],
    ['the labels overview', () => <LabelsView route={{ view: 'labels' }} />, 'Menu for label errand'],
    ['the label header', () => <LabelMenu label={label} />, 'Label menu'],
    ['a view', () => <ViewMenu view={view} />, 'Menu for view Waiting'],
  ] as const)('%s, pinned or not', async (_where, ui, name) => {
    for (const on of [false, true]) {
      await setFavourite('project', 'home', on)
      await setFavourite('label', 'errand', on)
      const r = await render(ui())
      expect(await actionsOf(r.container, name)).not.toContain('pin')
      await r.unmount()
      document.body.innerHTML = ''
    }
  })
})

describe('the pins are still written as before', () => {
  it('a project: one preference op, and no project op even when it is shared', async () => {
    await db.memberships.put({ projectId: 'home', role: 'editor', ownerId: 'bob', members: [] } as never)
    await setFavourite('project', 'home', true)
    expect(await ops()).toEqual(['user_prefs.favourites="project:home"'])
  })

  it('a label: one preference op', async () => {
    await setFavourite('label', 'errand', true)
    expect(await ops()).toEqual(['user_prefs.favourites="label:errand"'])
  })

  it('a saved filter pins with its flag and its entry in one batch, and unpins both', async () => {
    await setFavourite('view', 'v1', true)
    expect(await ops()).toEqual(['user_prefs.favourites="view:v1"', 'view.pinned=true'])
    expect(new Set((await db.outbox.toArray()).map((o) => o.ts)).size).toBe(1)
    await db.outbox.clear()
    await setFavourite('view', 'v1', false)
    expect(await ops()).toEqual(['user_prefs.favourites=""', 'view.pinned=false'])
  })
})
