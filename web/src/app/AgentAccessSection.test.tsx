// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deriveActivity, guestActorLabel } from '../lib/activity'
import { canEditComment, createComment } from '../lib/comments'
import { db } from '../lib/db'
import { toVersions } from '../lib/historyVersions'
import { duplicateTask } from '../lib/duplicate'
import { createTask } from '../lib/ops'
import { unusedSlots } from '../lib/rowSlots'
import type { Comment, Task } from '../lib/types'
import { click, flush, render, waitFor } from '../ui/test-utils'
import { AgentAccountsPage } from './AgentAccountsSection'
import { AgentChip } from './OriginChip'
import { CommentsView } from './task-detail/CommentsTab'

const DAY = 86_400_000
const agent = { id: 'ag_1', name: 'Night watch', kind: 'agent', ownerId: 'u1', createdAt: 1 }
const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const button = (text: string, root: ParentNode = document.body) => [...root.querySelectorAll('button')].find((b) => b.textContent === text)!

function stubServer(access: 'on' | 'off' | undefined, agents = [agent]) {
  const asked: string[] = []
  const bodies: Record<string, unknown> = {}
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const call = `${init?.method ?? 'GET'} ${new URL(url, 'http://x').pathname}`
    asked.push(call)
    if (init?.body) bodies[call] = JSON.parse(String(init.body))
    switch (call) {
      case 'GET /api/v1/agents': return json(200, { agents, access })
      case 'POST /api/v1/agents': return json(201, { ...agent, id: 'ag_2', name: 'New one' })
      case 'GET /api/v1/agents/ag_1/tokens': return json(200, { tokens: [
        { id: 'k1', name: 'Laptop', scope: 'agent', createdAt: 1, lastUsedAt: null, expiresAt: Date.now() + 9 * DAY },
        { id: 'k2', name: 'Old', scope: 'agent', createdAt: 1, lastUsedAt: null, expiresAt: 2 },
      ] })
      case 'POST /api/v1/agents/ag_1/tokens': return json(201, { secret: 'otak_shown_once', token: { id: 'k3', name: 'Agent token', scope: 'agent', createdAt: 1, lastUsedAt: null, expiresAt: Date.now() + 30 * DAY } })
      case 'POST /api/v1/agents/ag_1/disable': return json(200, { ...agent, disabledAt: 5 })
      case 'DELETE /api/v1/agents/ag_1/tokens/k1':
      case 'DELETE /api/v1/agents/ag_1': return json(204, null)
    }
    return json(404, { error: { code: 'not_found', message: 'not found' } })
  }))
  return { asked, bodies }
}

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => vi.unstubAllGlobals())

describe('agent accounts of the Workers edition', () => {
  it('asks only for what that server has, makes a key with its expiry, and stops and deletes', async () => {
    const { asked, bodies } = stubServer('on')
    const r = await render(<AgentAccountsPage isOwner />)
    await waitFor(() => !!r.container.querySelector('[data-agent-row=ag_1]'), 'the agent')
    await click(button('Manage'))
    await waitFor(() => document.querySelectorAll('[data-agent-key]').length === 2, 'its keys')
    expect(document.querySelector('[data-agent-key=k1]')?.textContent).toContain('expires')
    expect(document.querySelector('[data-agent-key=k2]')?.textContent).toContain('Expired')
    expect(document.querySelector('[data-agent-curl]')?.textContent).toContain('/api/v1/agent/tasks')

    const expiry = document.querySelector('[data-agent-keys] select') as HTMLSelectElement
    expiry.value = '30'
    expiry.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
    await click(document.querySelector('[data-agent-new-key]')!)
    await waitFor(() => document.body.textContent?.includes('otak_shown_once') ?? false, 'the key')
    expect(bodies['POST /api/v1/agents/ag_1/tokens']).toEqual({ name: 'Agent token', expiresInDays: 30 })
    await click(button('Revoke', document.querySelector('[data-agent-key=k1]')!))
    await waitFor(() => !document.querySelector('[data-agent-key=k1]'), 'the key to go')

    await click(document.querySelector('[data-agent-toggle]')!)
    await waitFor(() => !!button('Reactivate'), 'the agent to stop')
    await click(document.querySelector('[data-agent-delete]')!)
    await flush()
    await click(button('Delete', document.querySelector('[data-testid=confirm-dialog]')!))
    await waitFor(() => !r.container.querySelector('[data-agent-row]'), 'the agent to go')
    expect(asked.filter((call) => /a2a|projects|mcp|agent-access/.test(call))).toEqual([])
    await r.unmount()
  })

  it('says what is missing and makes nothing while no Client ID is set', async () => {
    stubServer('off', [])
    const r = await render(<AgentAccountsPage isOwner />)
    await waitFor(() => !!r.container.querySelector('[data-agents-off]'), 'the notice')
    expect((r.container.querySelector('[data-agent-new]') as HTMLButtonElement).disabled).toBe(true)
    await r.unmount()
  })

  it('leaves the page of the other servers as it is', async () => {
    const { asked } = stubServer(undefined)
    const r = await render(<AgentAccountsPage isOwner />)
    await waitFor(() => asked.includes('GET /api/v1/settings/a2a') && !!r.container.querySelector('[data-testid=agents-server-section]'), 'the A2A switch')
    await r.unmount()
  })
})

describe('what an agent wrote', () => {
  const memo = { id: 'c1', task_id: 't1', parent_id: null, body: '<img src=x onerror=alert(1)> **done** [x](javascript:alert(1))', author_id: 'u1', mentions: [], created_at: 1, edited_at: null, deleted_at: null, agent_name: 'Night watch', _clock: {} } as Comment

  it('names the agent on its comment, cleans it like any other, and offers no edit', async () => {
    const r = await render(
      <CommentsView taskId="t1" threads={[{ root: memo, replies: [] }]} me="u1" role="owner" members={[]} name={() => 'You'}
        onCreate={async () => true} onEdit={async () => true} onDelete={async () => undefined} />,
    )
    await flush()
    expect(r.container.querySelector('article')?.getAttribute('aria-label')).toBe('Comment by Night watch')
    expect(r.container.querySelector('[data-comment-agent]')).not.toBeNull()
    expect(r.container.querySelector('[onerror], a[href^=javascript]')).toBeNull()
    expect(button('Edit', r.container)).toBeUndefined()
    expect(button('Delete', r.container)).toBeDefined()
    expect([canEditComment(memo, 'u1'), canEditComment({ ...memo, agent_name: '' }, 'u1')]).toEqual([false, true])
    await r.unmount()
  })

  it('names the agent on the row, and keeps room for it', async () => {
    const r = await render(<AgentChip name="Night watch" />)
    expect(r.container.textContent).toContain('Added by Night watch')
    const shown = r.container.querySelector('[data-agent-made] > .truncate')!
    expect(shown.textContent).toBe('Night watch')
    expect(shown.parentElement!.className).toContain('min-w-0')
    expect(shown.parentElement!.className).not.toContain('shrink-0')
    const task = { id: 't1', project_id: null, labels: [] } as unknown as Task
    expect(unusedSlots([task])).toContain('origin')
    expect(unusedSlots([{ ...task, agent_name: 'Night watch' }])).not.toContain('origin')
    await r.unmount()
  })

  it('stands apart from its owner in the activity and the history', () => {
    const op = (id: string, field: string, value: unknown, ts: number, device: string) => ({ id, entity: 'task' as const, entityId: 't1', field, value, ts, device, actor: 'u1' })
    const events = deriveActivity([
      op('1', 'created_at', 1000, 1000, 'agent:ag_1'), op('2', 'agent_name', 'Night watch', 1000, 'agent:ag_1'),
      op('3', 'title', 'Edited', 1500, 'my-device'), op('4', 'priority', 1, 9000, 'agent:ag_1'), op('5', 'priority', 2, 19000, 'agent:other'),
    ])
    expect(events.map(guestActorLabel)).toEqual(['Night watch', null, 'AI assistant', null])
    const [version] = toVersions([{ ts: 1, userId: 'u1', device: 'agent:ag_1', changes: [
      { opId: '1', field: 'created_at', from: null, to: 1 }, { opId: '2', field: 'agent_name', from: null, to: 'Night watch' }, { opId: '3', field: 'title', from: null, to: 'x' },
    ] }] as never)
    expect(version.changes.map((c) => c.field)).toEqual(['title'])
  })

  it('is never claimed by what a person makes here', async () => {
    await db.meta.put({ key: 'userId', value: 'u1' })
    const mine = await createTask({ title: 'Mine' })
    await db.tasks.update(mine, { agent_name: 'Night watch' })
    const copy = await duplicateTask(mine)
    await createComment({ taskId: mine, body: 'Thanks' })
    expect((await db.tasks.get(copy))?.title).toBe('Mine')
    expect(await db.comments.count()).toBe(1)
    expect((await db.outbox.toArray()).filter((op) => op.field === 'agent_name')).toEqual([])
  })
})
