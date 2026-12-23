// Settings → AI → Agent accounts in the Workers edition (OpenSpec change agent-access):
// an agent there reads the owner's tasks, adds one, marks one urgent and adds a comment
// with its own expiring key, so it has no projects, A2A or assignment to set.
import { type FormEvent, useState } from 'react'
import { Badge, Button, ConfirmDialog, Dialog, DialogFooter, Field, Input, Notice, Select, SettingRow, SettingsSection, useCopy } from '../ui'
import { api, ApiError } from '../lib/api'
import type { ApiToken } from '../lib/assistants'
import { formatInstant } from '../lib/dates'
import { t } from '../lib/i18n'
import { cardCopy } from '../lib/settingsCopy'
import type { AgentAccount, AgentAccounts } from '../lib/types'
import { useAction } from '../lib/useAction'
import { useLoaded } from '../lib/useLoaded'
import { SecretReveal, tokenMeta } from './TokensSection'

const NAME_MAX = 60
const EXPIRY_DAYS = [30, 90, 180, 365]
const DEFAULT_EXPIRY = 90
const describe = (err: unknown) => (err instanceof ApiError ? err.message : t('Could not reach the server.'))

export function agentCurl(origin: string): string {
  return [
    `curl ${origin}/api/v1/agent/tasks \\`,
    '  -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \\',
    '  -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \\',
    '  -H "X-OpenTodo-Agent-Key: $OPENTODO_AGENT_KEY" \\',
    '  -H "Content-Type: application/json" \\',
    '  -d \'{"title":"Check the backup","priority":1}\'',
  ].join('\n')
}

function KeyMeta({ token }: { token: ApiToken }) {
  const expired = !!token.expiresAt && token.expiresAt <= Date.now()
  return (
    <p className="text-meta text-muted">
      {tokenMeta(token)}
      {token.expiresAt && <> · {expired ? t('Expired') : t('expires {date}', { date: formatInstant(token.expiresAt, 'date') })}</>}
    </p>
  )
}

function AgentKeys({ agent, off, canCreate }: { agent: AgentAccount; off: boolean; canCreate: boolean }) {
  const keys = useLoaded(async () => (await api.listAgentTokens(agent.id)).tokens, [agent.id], { initial: [] as ApiToken[] })
  const [name, setName] = useState('')
  const [days, setDays] = useState(DEFAULT_EXPIRY)
  const [secret, setSecret] = useState<string | null>(null)
  const { copy, copied } = useCopy()
  const { busy, error, run } = useAction({ describe })
  const example = agentCurl(window.location.origin)

  const create = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      const made = await api.createAgentKey(agent.id, name.trim() || t('Agent token'), days)
      setSecret(made.secret)
      setName('')
      keys.setData((prev) => [made.token, ...prev])
    })
  }
  const revoke = (id: string) =>
    void run(async () => {
      await api.deleteAgentToken(agent.id, id)
      keys.setData((prev) => prev.filter((key) => key.id !== id))
    })

  const failed = error ?? (keys.error ? describe(keys.error) : null)
  return (
    <div className="space-y-4" data-agent-keys>
      {failed && <Notice tone="danger">{failed}</Notice>}
      {secret && <div data-agent-secret><SecretReveal what={t('token')} secret={secret} /></div>}
      {keys.data.length > 0 && (
        <ul className="divide-y divide-soft rounded-control border border-soft bg-surface px-3">
          {keys.data.map((key) => (
            <li key={key.id} className="flex items-center justify-between gap-2 py-2" data-agent-key={key.id}>
              <div className="min-w-0">
                <p className="truncate text-body font-medium text-default">{key.name}</p>
                <KeyMeta token={key} />
              </div>
              <Button variant="ghost" size="sm" className="shrink-0 whitespace-nowrap" disabled={off || busy} aria-label={t('Revoke {name}', { name: key.name })} onClick={() => revoke(key.id)}>{t('Revoke')}</Button>
            </li>
          ))}
        </ul>
      )}
      <form className="space-y-3" onSubmit={create}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('Token name')}>
            <Input value={name} maxLength={NAME_MAX} disabled={off || busy || !canCreate} placeholder={t('Agent token')} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t('Expires after')}>
            <Select value={days} disabled={off || busy || !canCreate} onChange={(e) => setDays(Number(e.target.value))}>
              {EXPIRY_DAYS.map((n) => <option key={n} value={n}>{t('{n} days', { n })}</option>)}
            </Select>
          </Field>
        </div>
        <Button type="submit" variant="secondary" busy={busy} disabled={off || !canCreate} data-agent-new-key>{t('New token')}</Button>
      </form>
      <div className="space-y-2">
        <pre tabIndex={0} aria-label="curl" className="overflow-x-auto rounded-control bg-sunken p-3 font-mono text-meta text-default focus-visible:outline-2 focus-visible:outline-focus" data-scroll-x data-agent-curl>{example}</pre>
        <Button size="sm" variant="ghost" icon="copy" onClick={() => void copy(example)}>{copied ? t('Copied') : t('Copy')}</Button>
      </div>
    </div>
  )
}

export function AgentAccessSection({ accounts, connected }: { accounts: AgentAccounts; connected: boolean }) {
  const [agents, setAgents] = useState(accounts.agents)
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<AgentAccount | null>(null)
  const [name, setName] = useState('')
  const { busy, error, setError, run } = useAction({ describe })
  const canCreate = accounts.access === 'on'
  const open = agents.find((agent) => agent.id === openId)

  const create = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      const agent = await api.createAgent(name.trim())
      setAgents((prev) => [...prev, agent])
      setCreating(false)
      setOpenId(agent.id)
    })
  }
  const toggle = (agent: AgentAccount) =>
    void run(async () => {
      const updated = agent.disabledAt ? await api.reactivateAgent(agent.id) : await api.disableAgent(agent.id)
      setAgents((prev) => prev.map((other) => (other.id === agent.id ? updated : other)))
    })
  const remove = async (agent: AgentAccount) => {
    await api.deleteAgent(agent.id)
    setAgents((prev) => prev.filter((other) => other.id !== agent.id))
    setOpenId(null)
  }

  const failure = error && <Notice tone="danger">{error}</Notice>
  return (
    <>
      <SettingsSection title={cardCopy('agent-accounts').title} description={t('An agent can read your tasks, add one, mark one urgent and add a comment. It cannot edit, complete or delete.')}>
        {!canCreate && <div className="py-3" data-agents-off><Notice>{t('To use agents, set access.agentClientIds in opentodo.config.json and deploy.')}</Notice></div>}
        {!connected && <div className="py-3"><Notice>{t('Agent accounts need a connection to your server.')}</Notice></div>}
        {agents.map((agent) => (
          <div key={agent.id} data-agent-row={agent.id}>
            <SettingRow label={agent.name} icon="bot" status={agent.disabledAt ? <Badge hue="orange">{t('Disabled')}</Badge> : undefined}
              control={<Button variant="ghost" size="sm" disabled={!connected} onClick={() => { setError(null); setOpenId(agent.id) }}>{t('Manage')}</Button>} />
          </div>
        ))}
        <SettingRow label={t('New agent')}
          control={<Button variant="primary" size="sm" icon="plus" disabled={!connected || !canCreate} onClick={() => { setError(null); setName(''); setCreating(true) }} data-agent-new>{t('New agent')}</Button>} />
      </SettingsSection>
      {creating && (
        <Dialog title={t('New agent')} onClose={() => setCreating(false)} size="md" testId="new-agent">
          <form className="space-y-4" onSubmit={create}>
            {failure}
            <Field label={t('Name')} description={t('Shown on the tasks it takes and the changes it makes.')}>
              <Input value={name} maxLength={NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder={t('e.g. Chore manager')} aria-label={t('Agent name')} disabled={busy} data-autofocus />
            </Field>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setCreating(false)}>{t('Cancel')}</Button>
              <Button type="submit" variant="primary" busy={busy} disabled={!connected || !name.trim()}>{t('Continue')}</Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}
      {open && (
        <Dialog title={open.name} onClose={() => setOpenId(null)} size="lg" placement="side" testId="agent-detail">
          <div className="space-y-6" data-agent-detail={open.id}>
            {failure}
            <AgentKeys key={open.id} agent={open} off={!connected} canCreate={canCreate} />
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-soft pt-4">
              <Button variant="secondary" size="sm" disabled={!connected || busy} onClick={() => toggle(open)} data-agent-toggle>{open.disabledAt ? t('Reactivate') : t('Disable')}</Button>
              <Button variant="danger" size="sm" disabled={!connected || busy} onClick={() => setDeleting(open)} data-agent-delete>{t('Delete')}</Button>
            </div>
          </div>
        </Dialog>
      )}
      {deleting && (
        <ConfirmDialog title={t('Delete “{name}”?', { name: deleting.name })} consequence={t('Its keys stop working at once. The tasks and comments it added stay.')} confirmLabel={t('Delete')}
          onConfirm={() => remove(deleting)} onCancel={() => setDeleting(null)} />
      )}
    </>
  )
}
