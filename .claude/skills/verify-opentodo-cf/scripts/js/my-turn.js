const count = (selector) => document.querySelectorAll(selector).length;
const ready = () => document.querySelector('[data-lane], [data-my-turn-failure], [data-empty-state="my-turn"]');
const end = Date.now() + (P.timeoutMs ?? 20000);
while (!(P.until ? document.querySelector(P.until) : ready()) && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
const res = await fetch('/api/v1/my-turn');
const body = await res.text();
const answer = JSON.parse(body);
const seen = `${body}\n${[...res.headers].join('\n')}\n${document.documentElement.outerHTML}\n${JSON.stringify({ ...localStorage })}`;
return {
  path: location.pathname,
  api: { status: res.status, state: answer.state, reason: answer.reason ?? null, items: answer.items?.length ?? null },
  failure: document.querySelector('[data-my-turn-failure]')?.getAttribute('data-my-turn-failure') ?? null,
  empty: !!document.querySelector('[data-empty-state="my-turn"]'),
  decide: count('[data-lane="decide"] [data-work-item]'),
  running: !!document.querySelector('[data-lane="running"]'),
  waiting: count('[data-lane="running"] [data-work-item]'),
  titles: [...document.querySelectorAll('[data-lane] [data-work-item]')].map((el) => el.querySelector('.text-strong, [data-row-title]')?.textContent ?? el.textContent),
  clearable: count('[data-lane] [data-work-clear]'),
  elsewhere: !!document.querySelector('[data-my-turn-elsewhere]'),
  tasks: count('[data-lane] li[data-task-id]'),
  detail: document.querySelector('[data-work-detail]')?.getAttribute('data-work-detail') ?? null,
  answerHref: document.querySelector('[data-work-open]')?.getAttribute('href') ?? null,
  markup: count('[data-lane] img, [data-work-detail] img, [data-work-detail] script, a[href^="javascript:"]'),
  pwned: typeof window.__pwned !== 'undefined',
  leaked: (P.secrets ?? []).filter((s) => seen.includes(s)).length,
  overflow: document.documentElement.scrollWidth > innerWidth,
};
