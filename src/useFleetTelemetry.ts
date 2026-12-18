import { useEffect, useState } from 'react'
import { localApi } from './localState'
import type { FleetSnapshot } from './armada'

export function useFleetTelemetry(worldId?: string) {
  const [snapshot, setSnapshot] = useState<FleetSnapshot | null>(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    let cancelled = false, busy = false
    setSnapshot(null); setError('')
    const refresh = async () => {
      if (!worldId || busy) return
      busy = true
      try {
        const value = await localApi<FleetSnapshot>(`/api/fleet?worldId=${encodeURIComponent(worldId)}`)
        if (!cancelled && value.worldId === worldId) { setSnapshot(value); setError('') }
      } catch (failure) { if (!cancelled) setError((failure as Error).message) }
      finally { busy = false; if (!cancelled) setNow(Date.now()) }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 2000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [worldId])
  return { observations: snapshot && snapshot.worldId === worldId ? snapshot.observations : [], snapshot, error, now }
}
