// One item of observation in the panel slot (OpenSpec change my-turn): what to decide,
// where it came from and what would be sent, then the link to answer it. Everything it
// shows was written elsewhere, so it is drawn as text only, never as Markdown.
import { useEffect, type ReactNode } from 'react'
import { formatInstant } from '../../lib/dates'
import { t } from '../../lib/i18n'
import { workFeed, type WorkItem } from '../../lib/myTurn'
import { LinkButton } from '../../ui'
import { closePanel } from '../panel'
import { PanelFrame } from '../PanelFrame'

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

export function WorkItemPanel({ id }: { id: string }) {
  const item = workFeed.use().items.find((i) => i.id === id)
  const gone = !item
  useEffect(() => { if (gone) closePanel() }, [gone])
  return item ? <WorkItemDetail item={item} /> : null
}

export function WorkItemDetail({ item }: { item: WorkItem }) {
  const { request, source } = item
  const answers = item.kind === 'approval' || item.kind === 'review' || item.kind === 'question'
  return (
    <PanelFrame title={item.kind === 'run' && item.runState === 'queued' ? t('Queued') : kindName(item.kind)} testId="work-item">
      <div className="flex min-h-full flex-col" data-work-detail={item.id}>
        <div className="flex flex-1 flex-col gap-4 pb-4">
          <div>
            <h3 className="user-text text-h3 font-semibold text-strong">{itemTitle(item)}</h3>
            {item.expiresAt && <p className="mt-1 text-meta text-muted">{t('until {when}', { when: formatInstant(Date.parse(item.expiresAt), 'datetime') })}</p>}
          </div>
          {item.question && <p className={TEXT} data-work-question>{item.question}</p>}
          {item.error && <Part title={t('Error')}><p className={TEXT}>{item.error}</p></Part>}
          {source && <Part title={t('Source')}>{source.url ? <WebLink href={source.url}>{source.title}</WebLink> : <p className={TEXT}>{source.title}</p>}</Part>}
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
        </div>
        <div className="sticky -bottom-3 -mx-4 -mb-3 flex flex-wrap gap-2 border-t border-default bg-surface px-4 py-3">
          <LinkButton variant={answers ? 'primary' : 'secondary'} external href={item.url} data-work-open>{answers ? t('Answer in observation') : t('Open in observation')}</LinkButton>
          {item.conversationUrl && <LinkButton external href={item.conversationUrl} data-work-conversation>{t('Open conversation')}</LinkButton>}
        </div>
      </div>
    </PanelFrame>
  )
}
