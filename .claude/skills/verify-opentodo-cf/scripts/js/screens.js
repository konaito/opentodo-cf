const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let last = performance.now()
const observer = new PerformanceObserver(() => { last = performance.now() })
observer.observe({ type: 'resource' })

async function settled() {
  const start = performance.now()
  last = start
  while (performance.now() - last < P.quietMs && performance.now() - start < P.maxMs) await pause(50)
}

const visits = []
const links = new Set()
for (const path of P.paths) {
  const at = Date.now()
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate', { state: null }))
  await settled()
  for (const a of document.querySelectorAll('a[href]')) {
    const url = new URL(a.href, location.href)
    if (url.origin === location.origin && !url.pathname.startsWith('/api/')) links.add(url.pathname)
  }
  visits.push({
    path, at, until: Date.now(),
    shown: location.pathname,
    crashed: !!document.querySelector('[data-panel-error]'),
    overflow: document.documentElement.scrollWidth > innerWidth,
    text: (document.querySelector('#content') ?? document.body).innerText.length,
  })
}
observer.disconnect()
return { visits, links: [...links] }
