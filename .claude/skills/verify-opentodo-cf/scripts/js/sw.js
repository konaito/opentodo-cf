const readTrust = () => new Promise((resolve) => {
  const req = indexedDB.open('opentodo-app')
  req.onerror = () => resolve({ error: 'open failed' })
  req.onsuccess = () => {
    const db = req.result
    if (!db.objectStoreNames.contains('trust')) { db.close(); resolve(null); return }
    const get = db.transaction('trust', 'readonly').objectStore('trust').get('record')
    get.onsuccess = () => { db.close(); resolve(get.result ?? null) }
    get.onerror = () => { db.close(); resolve({ error: 'get failed' }) }
  }
})
const deadline = Date.now() + (P.timeoutMs ?? 60000)
let reg = null
let trust = null
while (Date.now() < deadline) {
  reg = await navigator.serviceWorker.getRegistration()
  trust = await readTrust()
  if (reg?.active && trust?.lastCheck) break
  await new Promise((r) => setTimeout(r, 2000))
}
const probe = {}
for (const p of ['/app-manifest.json', '/index.html', '/t.html', '/registerSW.js', '/sw.js']) {
  try { probe[p] = (await fetch(p, { cache: 'no-store', credentials: 'same-origin', redirect: 'error' })).status }
  catch (e) { probe[p] = 'throws ' + e.name + ' (redirect: error)' }
}
const lastCheck = trust?.lastCheck ?? null
return {
  registration: reg ? { scope: reg.scope, active: reg.active?.state ?? null, installing: !!reg.installing, waiting: !!reg.waiting } : null,
  controlled: !!navigator.serviceWorker.controller,
  trust: trust && !trust.error ? {
    mode: trust.mode, refuse: trust.refuse, keys: (trust.keys || []).length,
    current: trust.current ? { version: trust.current.version, files: Object.keys(trust.current.files || {}).length } : null,
    lastCheck,
  } : trust,
  passed: lastCheck?.passed === true && !lastCheck?.cause,
  changedFile: lastCheck?.cause === 'changed-file' ? (lastCheck.path ?? '') : null,
  probe,
}
