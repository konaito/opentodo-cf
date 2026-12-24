const json = { 'Content-Type': 'application/json' };
const post = async (path, body) => (await fetch(path, { method: 'POST', credentials: 'same-origin', headers: json, body: JSON.stringify(body) })).json();
if (P.seed) {
  const made = {};
  for (const [key, body] of Object.entries(P.seed.projects)) made[key] = (await post('/api/v1/projects', body)).id;
  for (const [key, { project, ...body }] of Object.entries(P.seed.tasks)) made[key] = (await post('/api/v1/tasks', { ...body, project_id: made[project] })).id;
  return made;
}
if (P.pick !== undefined) {
  const options = [...document.querySelectorAll('[data-facet-editor] [role="option"]')];
  const option = P.pick === null ? options[0] : options.find((o) => o.textContent.trim() === P.pick);
  option?.click();
  return { picked: !!option };
}
const rows = {};
const device = `verify-${crypto.randomUUID()}`;
for (let cursor = 0, more = navigator.onLine; more;) {
  const page = await post('/api/v1/sync', { device, cursor, ops: [] });
  for (const o of page.ops) {
    const row = rows[o.entityId] ??= { entity: o.entity, at: {} };
    if (!row.at[o.field] || row.at[o.field] < o.ts) { row.at[o.field] = o.ts; row[o.field] = o.value; }
  }
  cursor = page.cursor;
  more = page.hasMore;
}
const main = document.querySelector('main') ?? document.body;
const area = document.querySelector(`[data-testid="sidebar-areas"] [data-project-id="${P.area}"] [data-open-count]`)?.getAttribute('data-open-count');
const card = document.querySelector(`[data-projects-side="area"] [data-project-card="${P.area}"] [data-project-count]`)?.textContent.match(/\d+/)?.[0];
return {
  path: location.pathname,
  width: innerWidth,
  overflow: document.documentElement.scrollWidth > innerWidth,
  rows: Object.fromEntries([...main.querySelectorAll('li[data-task-id]')].map((li) => [li.getAttribute('data-task-id'), {
    title: li.querySelector('[data-row-title]')?.textContent.trim() ?? li.textContent.trim(),
    place: li.querySelector('[data-project], [data-fact="project"]')?.textContent.trim() ?? null,
  }])),
  facts: [...document.querySelectorAll('[data-fact]')].map((el) => el.getAttribute('data-fact')).filter((id) => id === 'area' || id === 'project'),
  count: Number(area ?? card ?? NaN),
  trash: [...document.querySelectorAll('[data-trash-id]')].map((el) => el.getAttribute('data-trash-id')),
  areaDeleted: !!rows[P.area]?.deleted_at,
  tasks: Object.entries(rows).filter(([, r]) => r.entity === 'task').map(([id, r]) => ({
    id, title: r.title, project: r.project_id ?? null, area: r.area_id ?? null, done: !!r.completed_at, deleted: !!r.deleted_at,
  })),
};
