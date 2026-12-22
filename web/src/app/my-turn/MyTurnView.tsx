import { use, useCallback, useEffect, useMemo, useState } from 'react'
import { formatInstant } from '../../lib/dates'
import { blockedMap } from '../../lib/dependencies'
import { t } from '../../lib/i18n'
import { resolveLabels } from '../../lib/labels'
import { useAllLabels, useProjectRepos, useProjects, useUserPrefsRow } from '../../lib/localData'
import { laneLabels, refreshWorkFeed, taskLanes, workFeed, type FailureReason, type TaskLane, type WorkItem } from '../../lib/myTurn'
import { buildProjectTree } from '../../lib/projects'
import { listSlotsOff } from '../../lib/rowSlots'
import { hasTimeColumn } from '../../lib/rowTime'
import { flattenTree } from '../../lib/tree'
import type { Task } from '../../lib/types'
import { canClear, isCleared, itemLane, readCleared, waitsForRetry } from '../../lib/workItems'
import { useRefreshWhileVisible } from '../../lib/useRefreshWhileVisible'
import { Button, EmptyState, Icon, IconButton, type IconName, LinkButton, ListGroupHeader, MenuItem, Notice, PageBody, PageHeader, Skeleton, StatusIndicator } from '../../ui'
import { act } from '../actionError'
import { useBulkList } from '../bulk/useBulkList'
import { LabelPickerDialog } from '../LabelPicker'
import { openPanel, setTaskSplit, usePanelOccupantKey } from '../panel'
import { navigate } from '../router'
import { openFromRow, useSidePanelChosen } from '../sidePanel'
import { ItemRowDrawContext } from '../task-list/rowDraw'
import { TaskRow } from '../TaskRow'
import { openTaskPage } from '../taskTrail'
import { completeWithUndo } from '../undoable'
import { useListKeys, useListState } from '../useListKeys'
import { useMethodInput } from '../method/useMethodInput'
import { clearWithUndo, itemTitle, kindName, WorkItemPanel, workPanelKey } from './WorkItemPanel'

const REFRESH_MS = 120_000
const CLOCK_MS = 30_000
const LANES: readonly TaskLane[] = ['decide', 'together', 'running']
const NO_ITEMS: readonly WorkItem[] = []

const ICONS: Record<WorkItem['kind'], IconName> = {
  approval: 'circle-check-big', review: 'eye', question: 'circle-help', failed: 'circle-alert', run: 'loader-circle',
}

function laneName(lane: TaskLane): string {
  return lane === 'decide' ? t('Decide') : lane === 'together' ? t('Together') : t('In the background')
}

function failureText(reason: FailureReason): string {
  switch (reason) {
    case 'timeout': return t('observation took too long to answer.')
    case 'unreachable': return t('observation can’t be reached.')
    case 'refused': return t('observation refused the connection. Check its service token.')
    case 'unreadable': return t('observation sent an answer that can’t be read.')
    case 'misconfigured': return t('The observation settings are incomplete.')
  }
}

const runStateName = (item: WorkItem) => (item.runState === 'queued' ? t('Queued') : t('Running'))

function WorkItemRow({ item, now, open, onOpen }: { item: WorkItem; now: number; open: boolean; onOpen: () => void }) {
  const draw = use(ItemRowDrawContext)
  const waits = waitsForRetry(item, now)
  const icon = waits ? 'clock' : ICONS[item.kind]
  const tone = item.kind === 'failed' && !waits ? 'text-danger' : 'text-muted'
  const said = waits ? null : item.question ?? item.error
  const lineOf = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ')
  const line = lineOf(item.repo, said)
  const status = item.kind === 'run' ? runStateName(item) : waits ? t('Retry from {when}', { when: formatInstant(Date.parse(item.retryAt!), 'datetime') }) : item.expiresAt ? t('until {when}', { when: formatInstant(Date.parse(item.expiresAt), 'date') }) : kindName(item.kind)
  const show = () => { onOpen(); openPanel(workPanelKey(item.id), () => <WorkItemPanel id={item.id} />) }
  const clear = canClear(item)
    ? <IconButton size="sm" icon="x" label={t('Clear from the list')} data-work-clear onClick={() => clearWithUndo(item)} className={draw ? '' : 'hover-reveal'} />
    : null
  if (draw) {
    return draw({ id: item.id, title: itemTitle(item), line: lineOf(item.repo, status, said), mark: <Icon name={icon} className={tone} />, end: clear, selected: open, onHold: show, attrs: { 'data-work-item': item.id } })
  }
  return (
    <li className={`group flex items-start rounded-control hover:bg-hover ${open ? 'bg-selected' : ''}`}>
      <button type="button" data-work-item={item.id} aria-current={open || undefined} onClick={show}
        className="row-inset flex min-h-9 min-w-0 flex-1 items-start gap-3 rounded-control py-2 text-start pointer-coarse:min-h-12">
        <span className={`flex h-5 shrink-0 items-center ${tone}`}><Icon name={icon} /></span>
        <span className="min-w-0 flex-1">
          <span className="user-text line-clamp-2 text-body text-strong">{itemTitle(item)}</span>
          {line && <span className="user-text line-clamp-1 text-meta text-muted">{line}</span>}
        </span>
        <span className="shrink-0 text-meta text-muted">
          {item.kind === 'run' ? <StatusIndicator tone={item.runState === 'queued' ? 'off' : 'busy'}>{status}</StatusIndicator> : status}
        </span>
      </button>
      <span className="flex w-8 shrink-0 justify-center pt-1">{clear}</span>
    </li>
  )
}

export function MyTurnView({ project }: { project?: string }) {
  useRefreshWhileVisible(useCallback(() => refreshWorkFeed(), []), REFRESH_MS)
  const feed = workFeed.use()
  const [now, setNow] = useState(Date.now)
  useRefreshWhileVisible(useCallback(() => setNow(Date.now()), []), CLOCK_MS)
  const prefs = useUserPrefsRow()
  const repos = useProjectRepos()
  const input = useMethodInput()
  const labels = useAllLabels()
  const projects = useProjects()
  const shownProject = project ? projects.find((p) => p.id === project) : undefined
  const [runningOpen, setRunningOpen] = useState(false)

  const laneOf = useMemo(() => laneLabels(labels), [labels])
  const within = useMemo(() => {
    if (!project) return null
    const node = buildProjectTree(projects).nodes.get(project)
    return new Set(node ? flattenTree([node]).map((n) => n.id) : [project])
  }, [project, projects])
  const lanes = useMemo(() => {
    if (!input) return null
    const all = taskLanes(input.tasks, laneOf)
    if (!within) return all
    const keep = (tasks: Task[]) => tasks.filter((task) => !!task.project_id && within.has(task.project_id))
    return { decide: keep(all.decide), together: keep(all.together), running: keep(all.running) }
  }, [input, laneOf, within])

  const current = useMemo(() => {
    const cleared = readCleared(prefs)
    return prefs === undefined ? NO_ITEMS : feed.items.filter((i) => !isCleared(i, cleared))
  }, [feed.items, prefs])
  const items = useMemo(() => {
    if (!within) return current
    const linked = new Set([...within].flatMap((id) => repos.get(id) ?? []))
    return current.filter((i) => i.repo !== null && linked.has(i.repo))
  }, [current, repos, within])
  const itemsOf = useMemo(() => ({
    decide: items.filter((i) => itemLane(i, now) === 'decide'),
    together: NO_ITEMS,
    running: items.filter((i) => itemLane(i, now) === 'running'),
  }), [items, now])
  const elsewhere = current.filter((i) => itemLane(i, now) === 'decide').length - itemsOf.decide.length

  const rows = useMemo(() => (lanes ? LANES.filter((l) => l !== 'running' || runningOpen).flatMap((l) => lanes[l].map((task) => ({ key: task.id, task }))) : []), [lanes, runningOpen])
  const tasks = useMemo(() => rows.map((r) => r.task), [rows])
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  const labelMap = useMemo(() => new Map(labels.filter((l) => !laneOf.has(l.id)).map((l) => [l.id, l])), [labels, laneOf])
  const blocked = useMemo(() => blockedMap(input?.tasks ?? []), [input])
  const timeColumn = useMemo(() => hasTimeColumn(tasks), [tasks])
  const slotsOff = useMemo(() => listSlotsOff(tasks), [tasks])
  const list = useListState()
  const { selected, setSelected, pickerFor, setPickerFor } = list
  const bulk = useBulkList(tasks)
  useListKeys({ ...list, rows, bulk, onIdleEscape: () => setSelected(null), sidePanel: true })
  useEffect(() => { if (selected && !rows.some((r) => r.key === selected)) setSelected(null) }, [rows, selected, setSelected])
  const sidePanel = useSidePanelChosen()
  useEffect(() => (sidePanel ? undefined : setTaskSplit(true)), [sidePanel])
  const openKey = usePanelOccupantKey()

  const loading = !lanes || feed.state === null || prefs === undefined
  const count = (l: TaskLane) => (lanes ? lanes[l].length : 0) + itemsOf[l].length
  const empty = !loading && LANES.every((l) => count(l) === 0)
  const runs = itemsOf.running.filter((i) => i.kind === 'run')
  const queued = runs.filter((i) => i.runState === 'queued').length
  const waiting = itemsOf.running.length - runs.length
  const runningDetail = [
    runs.length > 0 && t('{running} running, {queued} queued', { running: runs.length - queued, queued }),
    waiting > 0 && t('{n} to retry later', { n: waiting }),
  ].filter(Boolean).join(' · ')

  return (
    <PageBody width="list">
      <PageHeader title={t('My turn')} help="my-turn"
        actions={project
          ? <Button size="sm" variant="ghost" iconEnd="x" data-my-turn-clear aria-label={t('Clear filter')} onClick={() => navigate({ view: 'my-turn' })}><span className="user-text max-w-48 truncate">{shownProject?.name ?? t('Project')}</span></Button>
          : feed.conversationsUrl ? <LinkButton size="sm" variant="ghost" external href={feed.conversationsUrl}>{t('Conversations')}</LinkButton> : undefined}
        overflow={shownProject ? <MenuItem icon="folder" label={t('Open project')} onSelect={() => navigate({ view: 'project', id: shownProject.id })} /> : undefined} />
      {feed.state === 'failed' && feed.reason && (
        <div className="mb-3" data-my-turn-failure={feed.reason}>
          <Notice tone="warning" action={<Button size="sm" onClick={() => refreshWorkFeed(true)}>{t('Retry')}</Button>}>{failureText(feed.reason)}</Notice>
        </div>
      )}
      {bulk.render(rows.find((r) => r.key === selected)?.task.id ?? null)}
      {lanes && LANES.map((lane) => count(lane) > 0 && (
        <section key={lane} data-lane={lane} className="mb-4" aria-labelledby={`my-turn-${lane}`}>
          <div id={`my-turn-${lane}`}>
            <ListGroupHeader title={laneName(lane)} count={count(lane)} countLabel={(n) => t('{n, plural, one {# item} other {# items}}', { n })}
              detail={(lane === 'running' && runningDetail) || undefined}
              {...(lane === 'running' ? { collapsed: !runningOpen, onToggle: () => setRunningOpen((o) => !o) } : {})} />
          </div>
          {(lane !== 'running' || runningOpen) && (
            <ul>
              {itemsOf[lane].map((item) => <WorkItemRow key={item.id} item={item} now={now} open={openKey === workPanelKey(item.id)} onOpen={() => setSelected(null)} />)}
              {lanes[lane].map((task) => (
                <TaskRow key={task.id} task={task} project={task.project_id ? projectMap.get(task.project_id) : undefined}
                  labels={resolveLabels(task.labels, labelMap)} showProject={!project} selected={task.id === selected} timeColumn={timeColumn} slotsOff={slotsOff}
                  onMore={(from) => { setSelected(task.id); bulk.openActions(null, from) }} blockedBy={blocked.get(task.id)}
                  onToggle={() => act(completeWithUndo(task.id, !task.completed_at))}
                  selectOnClick onOpen={(e, intent) => { setSelected(task.id); openFromRow(task.id, e, intent) }}
                  onOpenPage={() => openTaskPage(task.id)} {...bulk.rowProps(task)} />
              ))}
            </ul>
          )}
        </section>
      ))}
      {loading && <Skeleton shape="row" count={3} />}
      {empty && feed.state !== 'failed' && (
        <div data-empty-state="my-turn">
          <EmptyState title={feed.state === 'off' && !project ? t('Tasks labelled Decide, Together or Delegated appear here.') : t('Nothing needs you now.')}
            action={{ label: t('Go to Today'), onClick: () => navigate({ view: 'today' }) }} />
        </div>
      )}
      {elsewhere > 0 && (
        <Button size="sm" variant="ghost" data-my-turn-elsewhere onClick={() => navigate({ view: 'my-turn' })}>
          {t('Show {n} more to decide', { n: elsewhere })}
        </Button>
      )}
      {!project && feed.truncated && <p className="px-2 text-meta text-muted">{t('Older items are in observation.')}</p>}
      <LabelPickerDialog taskId={pickerFor} onClose={() => setPickerFor(null)} />
    </PageBody>
  )
}
