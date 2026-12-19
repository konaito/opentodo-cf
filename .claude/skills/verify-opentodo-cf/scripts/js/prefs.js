const device = 'verify-opentodo-cf-read-' + Date.now()
let cursor = 0
let ops = []
for (let page = 0; page < 100; page++) {
  const r = await fetch('/api/v1/sync', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device, cursor, ops: [] }),
  })
  if (!r.ok) return { error: 'sync ' + r.status }
  const j = await r.json()
  ops = ops.concat(j.ops || [])
  cursor = j.cursor
  if (!j.hasMore) break
}
const last = (field) => {
  const op = ops.filter((o) => o.entity === 'user_prefs' && o.entityId === 'me' && o.field === field).sort((a, b) => a.ts - b.ts).pop()
  return op ? { value: op.value, ts: op.ts } : null
}
const tasks = await (await fetch('/api/v1/tasks', { credentials: 'same-origin' })).json()
return {
  first_run: last('first_run'),
  welcome: last('welcome'),
  liveTasks: (tasks.tasks || []).filter((t) => t.deleted_at == null).map((t) => ({ id: t.id, title: t.title })),
}
