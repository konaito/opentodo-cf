const look = () => ({
  path: location.pathname,
  rows: [...document.querySelectorAll('li[data-task-id]')]
    .map((li) => ({
      title: li.querySelector('[data-row-title]')?.textContent.trim() ?? '',
      agent: li.querySelector('[data-agent-made] [data-origin-text], [data-fact=agent] .truncate')?.textContent.trim() ?? null,
    }))
    .filter((row, i, all) => row.title.startsWith(P.prefix) && all.findIndex((other) => other.title === row.title) === i)
    .map((row) => ({ ...row, title: row.title.slice(P.prefix.length).trim() }))
    .sort((a, b) => (a.title < b.title ? -1 : 1)),
  memos: [...document.querySelectorAll('article')]
    .filter((article) => article.querySelector('[data-comment-agent]'))
    .map((article) => ({ author: article.querySelector('.text-body.font-semibold')?.textContent.trim() ?? '', text: article.querySelector('.user-text')?.textContent.trim() ?? '' })),
  history: document.querySelector('[data-task-dialog=history]')?.textContent.includes(`AI (${P.madeBy})`) ?? false,
  markup: document.querySelectorAll('article [onerror], article a[href^="javascript"]').length,
  agents: [...document.querySelectorAll('[data-agent-row]')].map((row) => row.querySelector('.text-strong')?.textContent.trim() ?? ''),
  agentsOff: !!document.querySelector('[data-agents-off]'),
  keys: document.querySelectorAll('[data-agent-key]').length,
  secretShown: !!document.querySelector('[data-agent-secret]'),
  madeBy: [...document.querySelectorAll('[data-fact=origin], [data-facts] *, [data-task-facts] *')].some((el) => el.textContent.includes(P.madeBy)),
  overflow: document.documentElement.scrollWidth > innerWidth,
});
const holds = (seen) => Object.entries(P.want ?? {}).every(([name, value]) => JSON.stringify(seen[name]) === JSON.stringify(value));
const end = Date.now() + (P.timeoutMs ?? 20000);
let seen = look();
while (!holds(seen) && Date.now() < end) {
  await new Promise((resolve) => setTimeout(resolve, 200));
  seen = look();
}
return { ...seen, asExpected: holds(seen) };
