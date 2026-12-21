const all = await (await fetch('/api/v1/tasks?include_deleted=true', { credentials: 'same-origin' })).json()
const mine = (all.tasks || []).filter((t) => typeof t.title === 'string' && t.title.startsWith(P.prefix))
const out = []
for (const t of mine) {
  const del = t.deleted_at == null ? (await fetch('/api/v1/tasks/' + encodeURIComponent(t.id), { method: 'DELETE', credentials: 'same-origin' })).status : 'already'
  const purge = (await fetch('/api/v1/tasks/' + encodeURIComponent(t.id) + '/purge', { method: 'DELETE', credentials: 'same-origin' })).status
  out.push({ id: t.id, title: t.title, delete: del, purge })
}
const after = await (await fetch('/api/v1/tasks?include_deleted=true', { credentials: 'same-origin' })).json()
return { removed: out, left: (after.tasks || []).filter((t) => typeof t.title === 'string' && t.title.startsWith(P.prefix)).length }
