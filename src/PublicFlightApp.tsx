import { useEffect, useState } from 'react'
import { PublicFlightView, type PublicFlightSnapshot } from './ShipOSPage'

export function PublicFlightApp() {
  const [snapshot, setSnapshot] = useState<PublicFlightSnapshot | null>(null)
  const [offline, setOffline] = useState(false)
  const [surface, setSurface] = useState(() => new URLSearchParams(location.search).get('page') === 'surface')
  useEffect(() => { const url = new URL(location.href); url.searchParams.set('page', surface ? 'surface' : 'telemetry'); history.replaceState({}, '', url) }, [surface])
  useEffect(() => {
    const controller = new AbortController()
    let busy = false
    const refresh = async () => {
      if (busy || controller.signal.aborted) return
      busy = true
      try {
        const response = await fetch('/api/public/flight', { cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) })
        if (!response.ok) throw Error('Flight feed unavailable')
        const next = await response.json() as PublicFlightSnapshot
        if (!controller.signal.aborted) { setSnapshot(next); setOffline(false) }
      } catch { if (!controller.signal.aborted) setOffline(true) }
      finally { busy = false }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 2000)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener('focus', refresh); window.removeEventListener('online', refresh) }
  }, [])
  const live = !offline && Boolean(snapshot?.connected)
  return <>
    <header className="betaHeader">
      <a href="/" className="betaBrand">SHIP<span className="betaBrandAccent">OS</span><span className="betaBrandMeta"><small>PUBLIC FLIGHT VIEW · READ ONLY</small></span></a>
      <nav aria-label="Public flight pages"><button aria-current={!surface ? 'page' : undefined} onClick={() => setSurface(false)}>Telemetry</button><button aria-current={surface ? 'page' : undefined} onClick={() => setSurface(true)}>Surface navigation</button></nav>
      <span className={`betaConnection ${live ? 'live' : snapshot?.packet ? 'snapshot' : ''}`}>{live ? 'Live broadcast' : snapshot?.packet ? 'Last known' : 'Waiting for broadcast'}</span>
      <a href="/auth/start">Owner sign-in</a>
    </header>
    <PublicFlightView snapshot={snapshot ? { ...snapshot, connected: live } : null} surface={surface} />
    <footer className="betaFooter">Read-only flight display · {offline ? 'Connection interrupted. Showing the last received snapshot.' : snapshot?.packet?.stamp ? `Last telemetry: ${new Date(snapshot.packet.stamp).toLocaleString()}` : 'No telemetry received yet.'} · Plans and ETA are display-only.</footer>
  </>
}
