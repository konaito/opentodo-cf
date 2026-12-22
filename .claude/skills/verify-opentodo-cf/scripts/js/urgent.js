const json = { 'Content-Type': 'application/json' };
const call = async (method, path, body) => {
  const r = await fetch(path, { method, credentials: 'same-origin', headers: json, body: body && JSON.stringify(body) });
  const text = await r.text();
  let value = null;
  try { value = JSON.parse(text); } catch { value = null; }
  return { status: r.status, value };
};
if (P.write) {
  const { status, value } = await call(P.write.method, P.write.path, P.write.body);
  return { status, id: value?.id ?? value?.task?.id ?? null };
}
const look = () => {
  const pill = document.querySelector('[data-sidebar-primary] [data-destination="urgent"] [data-count-tone="danger"]');
  return {
    path: location.pathname,
    titles: [...document.querySelectorAll('main li[data-task-id] [data-row-title], [data-page-body] li[data-task-id] [data-row-title]')]
      .map((el) => el.textContent.trim()).filter((t, i, all) => all.indexOf(t) === i)
      .filter((t) => t.startsWith(P.prefix)).map((t) => t.slice(P.prefix.length).trim()).sort(),
    empty: !!document.querySelector('[data-empty-state="urgent"]'),
    pill: pill ? Number(pill.getAttribute('data-open-count')) : null,
    destinations: [...document.querySelectorAll('[data-sidebar-primary] [data-destination]')].map((el) => el.getAttribute('data-destination')),
    tabs: [...document.querySelectorAll('[data-tab]')].map((el) => el.getAttribute('data-tab')),
    online: navigator.onLine,
    overflow: document.documentElement.scrollWidth > innerWidth,
  };
};
const wanted = P.titles && [...P.titles].sort().join('|');
const holds = (s) => (wanted === undefined || s.titles.join('|') === wanted) && (P.pill === undefined || s.pill === P.pill);
const end = Date.now() + (P.timeoutMs ?? 20000);
let seen = look();
while (!holds(seen) && Date.now() < end) {
  await new Promise((r) => setTimeout(r, 200));
  seen = look();
}
let task = null;
if (P.api) {
  const { value } = await call('GET', '/api/v1/tasks');
  const t = (value?.tasks ?? []).find((x) => x.title === `${P.prefix} ${P.api}`);
  task = t ? { priority: t.priority, completed: t.completed_at != null } : null;
}
return { ...seen, asExpected: holds(seen), task };
