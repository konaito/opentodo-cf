import type { WorkItem } from '../../lib/myTurn'

const base: WorkItem = {
  id: 'intervention:h_1:1:approval', lane: 'decide', kind: 'approval', title: 'Reply to the client: Weekly sync notes', question: null, error: null, runState: null,
  source: { title: 'Weekly sync notes', url: 'https://notes.example.com/42' },
  repo: null, hookName: 'Reply to the client', failures: 0, failedAt: null, retryAt: null,
  request: { target: 'chat', method: 'POST', path: '/messages', fields: [{ name: 'channel', value: '#client' }, { name: 'text', value: 'Hello,\n\nWe will share the two estimates by Friday.' }] },
  artifacts: [], conversationUrl: null, url: 'https://observation.example.com/inbox/h_1%3A1%3Aapproval', createdAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-08T00:00:00.000Z',
}

export const sampleItems = (): WorkItem[] => [
  base,
  { ...base, id: 'intervention:h_2:7:question', kind: 'question', title: 'Export fails on large files', repo: 'example/app', hookName: 'Fix a labelled issue', question: 'Split the export into pages, or raise the limit?', request: null, conversationUrl: 'https://yonabe.example.com/threads/run_7' },
  { ...base, id: 'execution:h_2:1', lane: 'running', kind: 'run', title: 'Dark mode for the report', repo: 'example/app', hookName: 'Fix a labelled issue', runState: 'running', source: null, request: null, expiresAt: null },
]

export const sampleFailure = (over: Partial<WorkItem> = {}): WorkItem => ({
  ...base, id: 'execution:h_2:4', kind: 'failed', title: 'Dates are one day off in the weekly report', repo: 'example/app', hookName: 'Fix a labelled issue',
  error: 'No pull request was opened. Last reply: the issue does not say which time zone the report uses.', failures: 3, failedAt: '2026-12-01T00:00:00.000Z',
  source: { title: 'Dates are one day off in the weekly report', url: 'https://github.com/example/app/issues/12' }, request: null, expiresAt: null, url: 'https://observation.example.com/executions/h_2%3A4', ...over,
})
