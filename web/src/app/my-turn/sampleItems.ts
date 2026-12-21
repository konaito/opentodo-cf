import type { WorkItem } from '../../lib/myTurn'

const base: WorkItem = {
  id: 'intervention:h_1:1:approval', lane: 'decide', kind: 'approval', title: 'Reply to the client: Weekly sync notes', question: null, error: null, runState: null,
  source: { title: 'Weekly sync notes', url: 'https://notes.example.com/42' },
  request: { target: 'chat', method: 'POST', path: '/messages', fields: [{ name: 'channel', value: '#client' }, { name: 'text', value: 'Hello,\n\nWe will share the two estimates by Friday.' }] },
  artifacts: [], conversationUrl: null, url: 'https://observation.example.com/inbox/h_1%3A1%3Aapproval', createdAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-08T00:00:00.000Z',
}

export const sampleItems = (): WorkItem[] => [
  base,
  { ...base, id: 'intervention:h_2:7:question', kind: 'question', title: 'Export fails on large files', question: 'Split the export into pages, or raise the limit?', request: null, conversationUrl: 'https://yonabe.example.com/threads/run_7' },
  { ...base, id: 'execution:h_2:1', lane: 'running', kind: 'run', title: 'Fix a labelled issue', runState: 'running', source: null, request: null, expiresAt: null },
]
