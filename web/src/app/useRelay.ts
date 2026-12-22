import { useEffect } from 'react'

/** The device relay answers AI connectors from the syncing tab while this device is opted in and unlocked (mcp-device-relay). */
export function useRelay(on: boolean): void {
  useEffect(() => {
    if (!on) return
    let stop: (() => void) | undefined, gone = false
    void Promise.all([import('../lib/relay'), import('./RelayConfirm')]).then(([m]) => { if (!gone) stop = m.startRelay() })
    return () => { gone = true; stop?.() }
  }, [on])
}
