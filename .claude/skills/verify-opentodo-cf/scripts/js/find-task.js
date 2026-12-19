const deadline = Date.now() + (P.timeoutMs ?? 20000)
let row = null
let api = []
let apiStatus = 0
while (Date.now() < deadline) {
  row = [...document.querySelectorAll('li[data-task-id]')]
    .find((li) => li.querySelector('[data-row-title]')?.textContent.trim() === P.title)?.getAttribute('data-task-id') ?? null
  const r = await fetch('/api/v1/tasks', { credentials: 'same-origin' })
  apiStatus = r.status
  const j = r.ok ? await r.json() : { tasks: [] }
  api = (j.tasks || []).filter((t) => t.title === P.title).map((t) => ({ id: t.id, title: t.title, deleted_at: t.deleted_at ?? null }))
  if (row && api.some((t) => t.id === row && t.deleted_at === null)) break
  await new Promise((r) => setTimeout(r, 1000))
}
return { row, apiStatus, api, found: !!row && api.some((t) => t.id === row && t.deleted_at === null) }
