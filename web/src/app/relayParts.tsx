import { Suspense, useEffect, useState, type ComponentType } from 'react'
import { lazy } from '../lib/lazy'
import { createStore } from '../lib/store'
import { useSyncStatus } from '../lib/sync'

const started = createStore('relayParts.started', false)
const Confirm = lazy((): Promise<{ default: ComponentType }> => import('./RelayConfirm').then((m) => ({ default: m.RelayConfirm }), () => ({ default: () => null })))
const Indicator = lazy((): Promise<{ default: ComponentType }> => import('./RelayIndicator').then((m) => ({ default: m.RelayIndicator }), () => ({ default: () => null })))

function useFirstSyncSettled(): boolean {
  const { state, lastSyncedAt } = useSyncStatus()
  const settled = lastSyncedAt !== null || (state !== 'idle' && state !== 'syncing')
  const [once, setOnce] = useState(settled)
  if (settled && !once) setOnce(true)
  return once
}

export function useRelay(on: boolean): void {
  const run = useFirstSyncSettled() && on
  useEffect(() => {
    if (!run) return
    let stop: (() => void) | undefined, gone = false
    void Promise.all([import('../lib/relay'), import('./RelayConfirm')]).then(([m]) => {
      if (gone) return
      stop = m.startRelay()
      started.set(true)
    })
    return () => { gone = true; stop?.(); started.set(false) }
  }, [run])
}

export function RelayConfirm() {
  return started.use() ? <Suspense fallback={null}><Confirm /></Suspense> : null
}

export function RelayIndicator() {
  return started.use() ? <Suspense fallback={null}><Indicator /></Suspense> : null
}
