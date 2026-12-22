// Everything shown here was written outside this app: draw it as text, never as Markdown or HTML.
import { useEffect, type ReactNode } from 'react'
import { formatInstant } from '../../lib/dates'
import { t } from '../../lib/i18n'
import { useProjectRepos, useProjects, useUserPrefsRow } from '../../lib/localData'
import { workFeed, type WorkItem } from '../../lib/myTurn'
import { canClear, clearFailureUndoable, isCleared, linkRepoUndoable, readCleared, waitsForRetry } from '../../lib/workItems'
import { Button, LinkButton } from '../../ui'
import { act } from '../actionError'
import { closePanel } from '../panel'
import { PanelFrame } from '../PanelFrame'
import { ProjectPickerField } from '../ProjectPickerField'
import { withListTransition } from '../motion'
import { withUndoToast } from '../undoable'

export const workPanelKey = (id: string) => `my-turn:${id}`

export const itemTitle = (item: WorkItem) => item.title ?? t('Untitled')

export function kindName(kind: WorkItem['kind']): string {
  switch (kind) {
    case 'approval': return t('Approval')
    case 'review': return t('Review', { context: 'result' })
    case 'question': return t('Question', { context: 'from AI' })
    case 'failed': return t('Failed')
    case 'run': return t('Running')
  }
}

export const retryText = (item: WorkItem, now: number) =>
  item.kind !== 'failed' || !item.retryAt ? null
    : waitsForRetry(item, now) ? t('Can be retried from {when}', { when: formatInstant(Date.parse(item.retryAt), 'datetime') }) : t('Can be retried now')

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="mb-1 text-meta font-medium text-muted">{title}</h4>
      {children}
    </section>
  )
}

const TEXT = 'user-text whitespace-pre-wrap text-body text-default'

function WebLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="user-text block rounded-chip text-body text-accent underline underline-offset-2 pointer-coarse:min-h-11">{children}</a>
}

export const clearWithUndo = (item: WorkItem) => act(withUndoToast(withListTransition(1, () => clearFailureUndoable(item))))

function RepoProject({ repo }: { repo: string }) {
  const projects = useProjects()
  const linked = useProjectRepos()
  const value = projects.find((p) => linked.get(p.id)?.includes(repo))?.id ?? null
  const link = (id: string | null) => {
    const name = projects.find((p) => p.id === id)?.name
    act(withUndoToast(linkRepoUndoable(repo, id, name ? t('Linked to {name}', { name }) : t('{repo} unlinked', { repo }))))
  }
  return (
    <section data-work-project>
      <Part title={t('Project for {repo}', { repo })}>
        <ProjectPickerField label={t('Project for {repo}', { repo })} projects={projects} value={value} onChange={link} rankContext="my-turn.repo" inbox={false} look="chip" />
      </Part>
    </section>
  )
}

export function WorkItemPanel({ id }: { id: string }) {
  const item = workFeed.use().items.find((i) => i.id === id)
  const cleared = readCleared(useUserPrefsRow())
  const gone = !item || isCleared(item, cleared)
  useEffect(() => { if (gone) closePanel() }, [gone])
  return item && !gone ? <WorkItemDetail item={item} /> : null
}

export function WorkItemDetail({ item }: { item: WorkItem }) {
  const { request, source } = item
  const retry = retryText(item, Date.now())
  const from = [item.repo, item.hookName === item.title ? null : item.hookName].filter(Boolean).join(' · ')
  const titled = source?.title === item.title ? source : null
  const answers = item.kind === 'approval' || item.kind === 'review' || item.kind === 'question'
  return (
    <PanelFrame title={item.kind === 'run' && item.runState === 'queued' ? t('Queued') : kindName(item.kind)} testId="work-item">
      <div className="flex min-h-full flex-col" data-work-detail={item.id}>
        <div className="flex flex-1 flex-col gap-4 pb-4">
          <div>
            <h3 className="user-text text-h3 font-semibold text-strong">
              {titled?.url ? <a href={titled.url} target="_blank" rel="noopener noreferrer" data-work-source className="rounded-chip underline decoration-dotted underline-offset-2">{itemTitle(item)}</a> : itemTitle(item)}
            </h3>
            {from && <p className="user-text mt-1 text-meta text-muted">{from}</p>}
            {item.failures > 1 && <p className="mt-1 text-meta text-muted">{t('Failed {n} times in a row', { n: item.failures })}</p>}
            {retry && <p className="mt-1 text-meta text-muted">{retry}</p>}
            {item.expiresAt && <p className="mt-1 text-meta text-muted">{t('until {when}', { when: formatInstant(Date.parse(item.expiresAt), 'datetime') })}</p>}
          </div>
          {item.question && <p className={TEXT} data-work-question>{item.question}</p>}
          {item.error && <Part title={t('Error')}><p className={TEXT}>{item.error}</p></Part>}
          {source && !titled && <Part title={t('Source')}>{source.url ? <WebLink href={source.url}>{source.title}</WebLink> : <p className={TEXT}>{source.title}</p>}</Part>}
          {request && (
            <Part title={t('Will be sent to {target}', { target: request.target })}>
              <div className="flex flex-col gap-3 rounded-control bg-sunken p-3" data-work-request>
                <p className="user-text text-meta text-muted">{request.method} {request.path}</p>
                {request.fields.map((f) => (
                  <div key={f.name}>
                    {f.name && <p className="user-text text-meta text-muted">{f.name}</p>}
                    <p className={TEXT}>{f.value}</p>
                  </div>
                ))}
              </div>
            </Part>
          )}
          {item.artifacts.length > 0 && <Part title={t('Results')}>{item.artifacts.map((url) => <WebLink key={url} href={url}>{url}</WebLink>)}</Part>}
          {item.repo && <RepoProject repo={item.repo} />}
        </div>
        <div className="sticky -bottom-3 -mx-4 -mb-3 flex flex-wrap gap-2 border-t border-default bg-surface px-4 py-3">
          <LinkButton variant={answers ? 'primary' : 'secondary'} external href={item.url} data-work-open>{answers ? t('Answer in observation') : t('Open in observation')}</LinkButton>
          {item.conversationUrl && <LinkButton external href={item.conversationUrl} data-work-conversation>{t('Open conversation')}</LinkButton>}
          {canClear(item) && <Button data-work-clear onClick={() => clearWithUndo(item)}>{t('Clear from the list')}</Button>}
        </div>
      </div>
    </PanelFrame>
  )
}
