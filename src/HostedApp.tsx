import { useEffect, useState } from 'react'
import { BetaNotice, MissionStart } from './LocalApp'
import { InstallerDownload, ModDownloads, appVersion, modDownload } from './ModDownloads'
import { ShipOSPage } from './ShipOSPage'
import { initializeLocalState, localApi } from './localState'
import type { LocalSession, WorldState } from './localState'
import { PublicFlightApp } from './PublicFlightApp'

type HostedReady = { session: LocalSession; world: WorldState }
type HostedStatus = { worldName: string; telemetry: { connected: boolean; stamp: string | null; receivedAt?: string | null; error: string }; missionSync?: { enabled: boolean; worldId: string | null; legacyAvailable: boolean } }
type RelayDevice = { id: string; label: string; createdAt: string; lastSeenAt: string | null; missionWorldId?: string | null; observedWorldId?: string | null; observedWorldName?: string | null }
let hostedBoot: Promise<HostedReady | null> | undefined

function bootHosted() {
  return hostedBoot ??= (async () => {
    const response = await fetch('/api/session', { cache: 'no-store' })
    if (response.status === 401 || response.status === 403) return null
    if (!response.ok) throw Error('Owner sign-in is temporarily unavailable.')
    const session = await response.json() as LocalSession
    if (session.role !== 'admin') return null
    const world = await localApi<WorldState>('/api/state')
    initializeLocalState(session, world, true)
    return { session, world }
  })()
}

function HostedAccess({ session, status, worldId }: { session: LocalSession; status: HostedStatus | null; worldId: string }) {
  const administrator = session.role === 'admin'
  const [devices, setDevices] = useState<RelayDevice[]>([])
  const [label, setLabel] = useState('Gaming PC')
  const [newToken, setNewToken] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [devicesError, setDevicesError] = useState('')
  const [pendingGrant, setPendingGrant] = useState<{ id: string; label: string; worldId: string; worldName: string } | null>(null)
  const refreshDevices = async () => {
    try { setDevices(await localApi<RelayDevice[]>('/api/admin/relay-devices')); setDevicesError('') }
    catch (error) { setDevicesError(error instanceof Error ? error.message : 'Relay devices could not be refreshed.'); throw error }
  }
  useEffect(() => {
    if (!administrator) return
    void refreshDevices().catch(() => undefined)
    const timer = window.setInterval(() => void refreshDevices().catch(() => undefined), 5000)
    return () => window.clearInterval(timer)
  }, [administrator])
  const act = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true); setMessage('')
    try { await fn(); await refreshDevices() } catch (error) { setMessage((error as Error).message) } finally { setBusy(false) }
  }
  return <div className="betaSettings">
    <ModDownloads />
    <section className="betaSettingsSection">
      <h3>WordPress access</h3>
      <p>Signed in as <strong>{session.displayName || 'an Echoboard member'}</strong>.</p>
      <p>Owner access: only the verified echoboard administrator account can open private records, configuration and downloads. Everyone else sees the public flight display.</p>
      <a href="/auth/logout">End this ShipOS session</a>
    </section>
    {administrator && <section className="betaSettingsSection">
      <h3>Gaming PC telemetry relay</h3>
      <p>Create a relay key, then paste it into Configuration on the ShipOS host. It uploads telemetry and synchronizes display-only flight paths for that host's broadcast world over outbound HTTPS. No home-network port is exposed.</p>
      <label>Gaming PC label<input value={label} onChange={event => setLabel(event.target.value)} maxLength={80} placeholder="Gaming PC" /></label>
      <button disabled={busy || !label.trim()} onClick={() => void act(async () => {
        const created = await localApi<RelayDevice & { token: string }>('/api/admin/relay-devices', { label: label.trim() })
        setNewToken(created.token)
        setMessage('Relay key created. Copy it now; the website stores only its hash and cannot show it again.')
      })}>Create relay key</button>
      {newToken && <div className="betaQr"><p><strong>Copy this key now.</strong> It is shown only once.</p><label>Telemetry relay key<input readOnly value={newToken} onFocus={event => event.currentTarget.select()} /></label><button disabled={busy} onClick={() => void navigator.clipboard.writeText(newToken).then(() => setMessage('Relay key copied. Paste it into the local ShipOS Configuration drawer.')).catch(() => setMessage('Automatic copy was blocked. Select the key above and copy it manually.'))}>Copy relay key</button></div>}
      {devices.map(device => <div className="betaDevice" key={device.id}><span>{device.label}<small>{device.lastSeenAt ? `Last upload ${new Date(device.lastSeenAt).toLocaleString()}` : 'Never connected'}</small><small>Observed world: {device.observedWorldName || device.observedWorldId || 'Waiting for its first game packet'}</small>{device.missionWorldId && <small>Private grant: {device.missionWorldId}</small>}{device.missionWorldId && device.observedWorldId && device.missionWorldId !== device.observedWorldId && <small>Revoke private access before granting a different world.</small>}</span><b>{device.missionWorldId ? 'Private mission read + write' : 'Telemetry + navigation only'}</b><div className="betaActions"><button disabled={busy || Boolean(devicesError) || !device.observedWorldId || device.observedWorldId === 'unassigned-world' || Boolean(device.missionWorldId)} onClick={() => { if (device.observedWorldId) setPendingGrant({ id: device.id, label: device.label, worldId: device.observedWorldId, worldName: device.observedWorldName || device.observedWorldId }) }}>Review private mission access</button>{device.missionWorldId && <button disabled={busy} onClick={() => void act(async () => { await localApi('/api/admin/relay-devices', { id: device.id, missionSync: false }); setPendingGrant(null); setMessage('Private mission access revoked for this key. Telemetry and navigation remain enabled; saved records were not deleted.') })}>Revoke private access</button>}<button disabled={busy} onClick={() => void act(async () => { await localApi('/api/admin/relay-devices', { id: device.id, revoke: true }); setNewToken(''); setPendingGrant(null); setMessage('Relay key revoked, including any private mission grant. Saved records were not deleted.') })}>Revoke entire key</button></div></div>)}
      {devicesError && <p role="alert" className="betaNotice">Could not refresh relay devices: {devicesError}. New private grants are disabled until the list refreshes.</p>}
      {pendingGrant && <div className="betaNotice" role="group" aria-label="Confirm private mission access"><h4>Grant this relay key private mission read + write?</h4><p><strong>{pendingGrant.label}</strong> will be able to read and replace synchronized mission records for <strong>{pendingGrant.worldName}</strong> (<code>{pendingGrant.worldId}</code>): vessel registration, itinerary, profiles, bookings, quarters, finances, logs, and notes. This extends its default telemetry-only access. Anyone holding this key receives that private authority, so keep it secret.</p><p>Public visitors still see only the flight display. Device credentials and AI settings stay local. This grant does not authorize game controls, AI chat, NPC deployment, or in-game credit changes. Enable synchronization separately on the local ShipOS host.</p>{devices.find(device => device.id === pendingGrant.id)?.observedWorldId !== pendingGrant.worldId && <p role="alert">This relay’s observed world changed. Cancel and review its current world before granting access.</p>}<div className="betaActions"><button disabled={busy || Boolean(devicesError) || devices.find(device => device.id === pendingGrant.id)?.observedWorldId !== pendingGrant.worldId} onClick={() => void act(async () => { await localApi('/api/admin/relay-devices', { id: pendingGrant.id, missionSync: true, worldId: pendingGrant.worldId }); setPendingGrant(null); setMessage('Private mission access granted for that world. Enable private mission synchronization in the local ShipOS Configuration drawer next.') })}>Confirm private grant for this world</button><button disabled={busy} onClick={() => setPendingGrant(null)}>Cancel</button></div></div>}
      <p className="betaMuted">Only the echoboard owner can change a route here; public visitors can watch it, including its name and exact XYZ. Default keys can read/write the broadcast world’s destination and cruise speed, but cannot read private mission records. A separate, world-bound private grant allows mission read + write only after you explicitly enable it. Neither kind of key can steer ships, send AI chat, approve NPC deployment, or change in-game credits.</p>
    </section>}
    {administrator && <section className="betaSettingsSection"><h3>Private mission synchronization</h3><p>{status?.missionSync?.enabled ? `World-bound private records are configured for ${status.missionSync.worldId || worldId}.` : 'No world-bound private mission register has been selected yet.'} The local host reports the actual synchronization connection and any conflicts; a granted key alone does not mean its records are current.</p><p>Grant the correct relay key private access above, then opt in on the local host. When both copies change, the host preserves snapshots and asks which whole-world version to use. Never choose a version just to dismiss a warning.</p>{status?.missionSync?.legacyAvailable && <p><a href="/api/admin/mission-sync/legacy-backup" download>Download the previous hosted-only mission records</a> — kept separately so your older hosted work is not silently merged or discarded.</p>}<p className="betaMuted">Revoking a private grant stops that key’s access but does not delete hosted records or make them public.</p></section>}
    {message && <p role="status" className="betaNotice">{message}</p>}
  </div>
}

export function HostedApp() {
  const [ready, setReady] = useState<HostedReady | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<HostedStatus | null>(null)
  const [page, setPage] = useState<'telemetry' | 'story' | 'fleet' | 'surface'>(() => { const page = new URLSearchParams(location.search).get('page'); return page === 'story' || page === 'fleet' || page === 'surface' ? page : 'telemetry' })
  useEffect(() => { const url = new URL(location.href); url.searchParams.set('page', page); history.replaceState({}, '', url) }, [page])
  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    void bootHosted().then(value => {
      if (cancelled || !value) return
      setReady(value)
      const refresh = () => void localApi<HostedStatus>('/api/status').then(value => { if (!cancelled) setStatus(value) }).catch(() => { if (!cancelled) setStatus(current => current ? { ...current, telemetry: { ...current.telemetry, connected: false } } : current) })
      refresh()
      timer = window.setInterval(refresh, 3000)
    }).catch((reason: Error) => {
      if (!cancelled) setError(reason.message)
    })
    const accessLost = () => { setReady(null); window.location.replace('/') }
    window.addEventListener('shipos:access-lost', accessLost)
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener('shipos:access-lost', accessLost) }
  }, [])
  if (!ready) return <PublicFlightApp />
  const readOnly = ready?.session.role !== 'admin'
  const hasTelemetrySnapshot = Boolean(status?.telemetry.stamp)
  const telemetryStatusLabel = status?.telemetry.connected
    ? 'Live broadcast'
    : hasTelemetrySnapshot ? 'Last known' : readOnly ? 'Read only' : 'Administrator'
  const telemetryDetail = status?.telemetry.connected
    ? 'Game broadcasting · map updates automatically every 2 seconds'
    : hasTelemetrySnapshot
      ? `Map showing last known telemetry · ${new Date(status?.telemetry.receivedAt || status!.telemetry.stamp!).toLocaleString()}`
      : ready?.session.role === 'admin' ? 'Waiting for the first gaming PC relay packet' : 'No telemetry snapshot has been received yet'
  return <>
    <header className="betaHeader"><a href="/" className="betaBrand" aria-label="ShipOS home">SHIP<span className="betaBrandAccent">OS</span><span className="betaBrandMeta"><small>HOSTED BETA · v{appVersion}</small></span></a><nav aria-label="Main pages"><button aria-current={page === 'telemetry' ? 'page' : undefined} onClick={() => setPage('telemetry')}>Telemetry</button><button aria-current={page === 'surface' ? 'page' : undefined} onClick={() => setPage('surface')}>Surface navigation</button><button aria-current={page === 'fleet' ? 'page' : undefined} onClick={() => setPage('fleet')}>Fleet telemetry</button><button aria-current={page === 'story' ? 'page' : undefined} onClick={() => setPage('story')}>Covenant</button></nav>{ready && <div className="betaHeaderDownloads"><InstallerDownload /><a className="betaModDownload" href={modDownload} download>Mod ZIP ↓</a></div>}<span className={`betaConnection ${status?.telemetry.connected ? 'live' : hasTelemetrySnapshot ? 'snapshot' : ''}`}>{telemetryStatusLabel}</span></header>
    {ready ? <>
      <div className="betaStatus"><span>{status?.worldName || ready.world.name}</span><span>{telemetryDetail}</span>{page === 'story' && <span>{status?.missionSync?.enabled ? 'Private world records · check host for sync status' : 'Hosted-only private records'}</span>}</div>
      {page === 'story' && <MissionStart viewer={readOnly} />}
      <ShipOSPage readOnly={readOnly} worldId={ready.world.worldId} telemetrySource="hosted" telemetryLive={Boolean(status?.telemetry.connected)} experience={page === 'telemetry' ? 'navigation' : page === 'fleet' ? 'fleet' : page === 'surface' ? 'surface' : 'console'} configuration={<HostedAccess session={ready.session} status={status} worldId={ready.world.worldId} />} />
    </> : <section className="betaMission"><h1>{error ? 'ShipOS could not open' : 'Checking your Echoboard account…'}</h1><p>{error || 'WordPress is confirming your session.'}</p>{error && <><a className="betaPrimary" href="/auth/start">Try WordPress again</a> <a href="https://echoboardhq.com/">Return to Echoboard HQ</a></>}</section>}
    <footer className="betaFooter">Free &amp; open source · MIT · Echoboard HQ WordPress access · Hosted records</footer>
    <BetaNotice />
  </>
}
