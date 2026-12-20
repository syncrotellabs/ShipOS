import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { normalizeMapPreferences, type MapPreferences } from './mapPresentation'

// Display-only, per-browser/per-world preferences; never written to mission state.
export function useMapPreferences(scope: string) {
  const key = `shipos-map-display-v1:${encodeURIComponent(scope)}`
  const read = useCallback(() => {
    try { return normalizeMapPreferences(JSON.parse(window.localStorage.getItem(key) || 'null')) }
    catch { return normalizeMapPreferences(null) }
  }, [key])
  const initial = useMemo(read, [read])
  const [stored, setStored] = useState({ key, value: initial })
  const current = stored.key === key ? stored.value : initial
  const currentRef = useRef(current)
  currentRef.current = current
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setStored({ key, value: read() })
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [key, read])
  const update = useCallback((change: (previous: MapPreferences) => MapPreferences) => {
    const value = normalizeMapPreferences(change(currentRef.current))
    currentRef.current = value
    setStored({ key, value })
    try { window.localStorage.setItem(key, JSON.stringify(value)) } catch { /* Storage may be disabled or full. */ }
  }, [key])
  return [current, update] as const
}
