const device = 'verify-opentodo-cf-restore'
const ts = Date.now()
const ops = Object.entries(P.values).map(([field, value], i) => ({
  id: crypto.randomUUID(), entity: 'user_prefs', entityId: 'me', field, value, ts: ts + i, device,
}))
const r = await fetch('/api/v1/sync', {
  method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ device, cursor: 0, ops, features: ['push_only'] }),
})
const j = r.ok ? await r.json() : {}
return { status: r.status, applied: j.applied ?? 0, rejected: j.rejected ?? null, wrote: ops.map((o) => ({ field: o.field, value: o.value })) }
