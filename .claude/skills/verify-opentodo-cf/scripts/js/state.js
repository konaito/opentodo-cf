const me = await fetch('/api/v1/me', { credentials: 'same-origin' }).catch(() => null)
const body = me && me.ok ? await me.json().catch(() => null) : null
return {
  origin: location.origin,
  path: location.pathname,
  me: { status: me ? me.status : 0, email: body?.user?.email ?? null, workspaces: body?.workspaces?.length ?? 0 },
  setup: document.querySelector('[data-setup]')?.getAttribute('data-setup') ?? null,
  quickAdd: !!document.querySelector('[data-quick-add-row] [role=combobox]'),
  myTurn: !!document.querySelector('[data-lane], [data-my-turn-failure], [data-empty-state="my-turn"]'),
  rows: document.querySelectorAll('li[data-task-id]').length,
}
