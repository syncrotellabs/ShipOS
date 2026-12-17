import { useCallback, useEffect, useRef, useState } from 'react'
import { localApi } from './localState'

export type NavigationDestination = { id: string; name: string; kind: 'body' | 'relay' | 'ship' | 'station' | 'gps' | 'asteroid' | 'radar' | 'signal' | 'waypoint' | 'custom'; x: number; y: number; z: number }
export type SharedNavigationPlan = { destination: NavigationDestination; cruiseSpeed: number }
type Snapshot = { worldId: string; revision: string; sequence: number; authority: 'local' | 'hosted'; plan: SharedNavigationPlan | null; synchronized?: boolean; error?: string; canEdit?: boolean }

// The projected route is separate from mission-record autosave. Incoming routes
// never re-publish themselves and cannot collide with an unrelated story edit.
export function useSharedNavigation(worldId?: string) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const current = useRef(snapshot), world = useRef(worldId), writing = useRef(false), serial = useRef(0)
  const reading = useRef(false)
  current.current = snapshot; world.current = worldId
  const load = useCallback(async () => {
    if (!worldId || writing.current || reading.current) return
    reading.current = true
    const request = ++serial.current
    try {
      const value = await localApi<Snapshot>(`/api/navigation?worldId=${encodeURIComponent(worldId)}`)
      if (world.current === worldId && request === serial.current) { current.current = value; setSnapshot(value); setLoadError('') }
    } catch (failure) {
      if (world.current === worldId && request === serial.current) setLoadError((failure as Error).message)
    } finally { reading.current = false }
  }, [worldId])
  useEffect(() => {
    setSnapshot(null); current.current = null; setError(''); setLoadError(''); ++serial.current
    void load()
    const resume = () => { if (document.visibilityState === 'visible') void load() }
    const timer = window.setInterval(() => void load(), 2000)
    window.addEventListener('online', resume); document.addEventListener('visibilitychange', resume)
    return () => { ++serial.current; window.clearInterval(timer); window.removeEventListener('online', resume); document.removeEventListener('visibilitychange', resume) }
  }, [load])
  const publish = async (plan: SharedNavigationPlan | null) => {
    const base = current.current
    if (!worldId || base?.worldId !== worldId || base.canEdit === false || writing.current) return false
    writing.current = true; setSaving(true); ++serial.current
    try {
      const value = await localApi<Snapshot>('/api/navigation', { worldId, expectedRevision: base.revision, authority: base.authority, plan }, 'PUT')
      if (world.current !== worldId) return false
      current.current = value; setSnapshot(value); setError('')
      return true
    } catch (failure) {
      if (world.current === worldId) setError((failure as Error).message)
      return false
    } finally { writing.current = false; setSaving(false); void load() }
  }
  const active = snapshot?.worldId === worldId ? snapshot : null
  return {
    plan: active?.plan || null, publish,
    ready: Boolean(active) && active?.canEdit !== false && !saving,
    status: saving ? 'Sharing flight path…' : error || loadError || active?.error || (!active ? 'Waiting for shared navigation…' : active.synchronized === false ? 'Last known route · relay unavailable' : active.authority === 'hosted' ? 'Flight path synced through Echoboard' : 'Flight path shared on this host · Echoboard relay off'),
  }
}
