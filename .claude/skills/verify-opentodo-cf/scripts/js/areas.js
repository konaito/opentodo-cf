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
const group = (name) => document.querySelector(`[data-testid="sidebar-${name}"]`);
const names = (name) => [...(group(name)?.querySelectorAll('[data-project-id]') ?? [])].map((b) => b.querySelector('.truncate')?.textContent.trim());
const cards = (side) => [...document.querySelectorAll(`[data-projects-side="${side}"] [data-project-card]`)];
const seenOnScreen = (el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; };
const main = () => document.querySelector('main') ?? document.body;
const look = () => ({
  path: location.pathname,
  groups: [...document.querySelectorAll('[data-testid="sidebar-projects"], [data-testid="sidebar-areas"]')].map((g) => g.getAttribute('data-testid').slice('sidebar-'.length)),
  favourites: !!document.querySelector('[data-favourite]'),
  areas: names('areas'),
  projects: names('projects'),
  hint: !!document.querySelector('[data-areas-empty]')?.textContent.trim(),
  add: !!group('areas')?.querySelector('[data-new-area]'),
  sides: [...document.querySelectorAll('[data-projects-side]')].map((s) => s.getAttribute('data-projects-side')),
  cards: { project: cards('project').length, area: cards('area').length },
  areasOnScreen: cards('area').filter(seenOnScreen).length,
  tasks: main().querySelectorAll('li[data-task-id]').length,
  progress: !!main().querySelector('[data-page-header] [data-progress-ring], [data-page-header] [data-project-progress], [data-page-header] [role="progressbar"]'),
  trash: [...document.querySelectorAll('[data-trash-id]')].map((el) => el.getAttribute('data-trash-id')),
  tabs: [...document.querySelectorAll('[data-tab]')].map((el) => el.getAttribute('data-tab')),
  online: navigator.onLine,
  overflow: document.documentElement.scrollWidth > innerWidth,
});
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const holds = (s) => (!P.areas || same(s.areas, P.areas)) && (!P.projects || same(s.projects, P.projects)) && (!P.has || s.projects.includes(P.has))
  && (!P.cards || (s.cards.project === P.cards.project && s.cards.area === P.cards.area));
const end = Date.now() + (P.timeoutMs ?? 20000);
let seen = look();
while (!holds(seen) && Date.now() < end) {
  await new Promise((r) => setTimeout(r, 200));
  seen = look();
}
let server = null;
while (P.server !== undefined) {
  const { value } = await call('GET', '/api/v1/projects');
  server = (value?.projects ?? value ?? []).filter((p) => !p.deleted_at).map((p) => ({ id: p.id, name: p.name, area: p.flow_mode === 'area', position: p.position }));
  if (server.length === P.server || Date.now() >= end) break;
  await new Promise((r) => setTimeout(r, 300));
}
return { ...seen, asExpected: holds(seen) && (P.server === undefined || server.length === P.server), server };
