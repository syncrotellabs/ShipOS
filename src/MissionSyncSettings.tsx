import { useEffect, useState } from 'react'
import { downloadRecovery, flushPendingState, localApi } from './localState'

export type MissionSyncStatus = {
  enabled: boolean
  worldId: string | null
  connected: boolean
  lastSuccessAt: string | null
  error: string
  conflict: boolean
  localRevision: number | null
  remoteRevision: number | null
}

type Resolution = { side: 'local' | 'hosted'; worldId: string; localRevision: number; remoteRevision: number }

export function missionSyncLabel(sync?: MissionSyncStatus | null) {
  if (!sync) return 'Private mission sync unavailable'
  if (sync.conflict) return 'Private mission sync needs review — both copies changed'
  if (!sync.enabled) return 'Private mission sync paused'
  if (sync.error) return `Private mission sync: ${sync.error}`
  return sync.connected ? 'Private mission records synchronized' : 'Private mission sync waiting for Echoboard'
}

export function MissionSyncSettings(props: {
  status?: MissionSyncStatus
  worldId: string
  openedWorldId: string
  worldName: string
  stableWorld: boolean
  relayEnabled: boolean
  refresh: () => Promise<void>
}) {
  const [sync, setSync] = useState<MissionSyncStatus | null>(props.status || null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [enableWorld, setEnableWorld] = useState<string | null>(null)
  const [resolution, setResolution] = useState<Resolution | null>(null)
  useEffect(() => { if (props.status) setSync(props.status) }, [props.status])
  useEffect(() => {
    let cancelled = false
    void localApi<MissionSyncStatus>('/api/admin/mission-sync').then(value => { if (!cancelled) setSync(value) }).catch(error => { if (!cancelled) setMessage(error.message) })
    return () => { cancelled = true }
  }, [])
  useEffect(() => { setEnableWorld(null); setResolution(null) }, [props.worldId])
  const canEnable = Boolean(props.relayEnabled && props.stableWorld && props.worldId && props.worldId !== 'unassigned-world' && props.worldId === props.openedWorldId)
  const canResolve = Boolean(sync?.conflict && sync.worldId && sync.worldId === props.openedWorldId && sync.worldId === props.worldId && Number.isSafeInteger(sync.localRevision) && Number.isSafeInteger(sync.remoteRevision))
  const revisionChanged = Boolean(resolution && (!canResolve || !sync?.conflict || resolution.worldId !== sync.worldId || resolution.localRevision !== sync.localRevision || resolution.remoteRevision !== sync.remoteRevision))
  const act = async (request: Record<string, unknown>, success: string, flush = false) => {
    if (busy) return
    setBusy(true); setMessage('')
    try {
      if (flush) await flushPendingState()
      const updated = await localApi<MissionSyncStatus>('/api/admin/mission-sync', request)
      setSync(updated); setEnableWorld(null); setResolution(null); setMessage(success)
      await props.refresh()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Private mission synchronization could not be updated.')
      try { setSync(await localApi<MissionSyncStatus>('/api/admin/mission-sync')) } catch { /* Keep the last-known status visible. */ }
    } finally { setBusy(false) }
  }
  const prepareResolution = (side: Resolution['side']) => {
    if (busy || !canResolve || !sync?.worldId || sync.localRevision === null || sync.remoteRevision === null) return
    setResolution({ side, worldId: sync.worldId, localRevision: sync.localRevision, remoteRevision: sync.remoteRevision })
    setEnableWorld(null)
  }
  return <section className="betaSettingsSection" aria-label="Private mission synchronization">
    <h3>Private mission synchronization</h3>
    <p>Keep this world’s private records together on this ShipOS host and Echoboard: vessel registration, itinerary, contacts and crew profiles, bookings, quarters, finances, logs, and notes. Shared destinations and cruise speed continue through the navigation relay.</p>
    <p><strong>These records remain private to the echoboard owner account.</strong> They are not added to the public flight view. Relay credentials, device access, AI host/model settings, and other machine configuration stay local.</p>
    <ol className="betaSteps"><li>Enable the telemetry relay above and let this world broadcast.</li><li>On Echoboard, sign in as the owner and grant this relay key <strong>Private mission read + write</strong> for its observed game world.</li><li>Enable private synchronization here. If both copies already contain different work, review the conflict before choosing which copy to keep.</li></ol>
    <p><strong>{missionSyncLabel(sync)}</strong>{sync?.lastSuccessAt ? ` · last success ${new Date(sync.lastSuccessAt).toLocaleString()}` : ''}</p>
    <p className="betaMuted">Current game world: {props.worldName || props.worldId || 'Not identified'}{sync?.worldId ? ` · Sync world: ${sync.worldId}` : ''}.{sync?.localRevision !== null && sync?.localRevision !== undefined ? ` Local revision ${sync.localRevision}.` : ''}{sync?.remoteRevision !== null && sync?.remoteRevision !== undefined ? ` Hosted revision ${sync.remoteRevision}.` : ''}</p>
    {!canEnable && !sync?.enabled && <p className="betaNotice">{!props.relayEnabled ? 'Enable the Echoboard telemetry relay first.' : !props.stableWorld || !props.worldId || props.worldId === 'unassigned-world' ? 'Waiting for a stable game-world identity. Start the game and its telemetry collector.' : 'The game world changed. Reload ShipOS to open that world’s records before enabling synchronization.'}</p>}
    <div className="betaActions"><button type="button" disabled={busy || Boolean(sync?.enabled) || !canEnable || !sync} onClick={() => { setEnableWorld(props.worldId); setResolution(null) }}>Enable private mission sync</button><button type="button" disabled={busy || !sync?.enabled} onClick={() => void act({ enabled: false }, 'Private synchronization paused. Both copies and their saved records are retained.')}>Pause private sync</button></div>
    {enableWorld && <div className="betaNotice" role="group" aria-label="Confirm private synchronization"><h4>Share private records for this world?</h4><p>This permits bidirectional synchronization of the mission data listed above for <strong>{props.worldName || enableWorld}</strong>. It does not expose them publicly. Confirm only after granting this relay key private access on Echoboard.</p><div className="betaActions"><button type="button" disabled={busy || !canEnable || enableWorld !== props.worldId} onClick={() => void act({ enabled: true, worldId: enableWorld }, 'Private mission sync enabled. Watch the status above for synchronization or any conflict requiring review.', true)}>Confirm enable for this world</button><button type="button" disabled={busy} onClick={() => setEnableWorld(null)}>Cancel</button></div></div>}
    {sync?.conflict && <div className="betaNotice" role="group" aria-label="Mission synchronization conflict"><h4>Both copies changed — choose deliberately</h4><p>Synchronization is stopped so neither copy silently overwrites the other. Download both versions first. Choosing a version replaces the other copy’s synchronized records; snapshots are preserved. This is a whole-world choice, not a field-by-field merge.</p><div className="betaActions"><a href="/api/admin/mission-sync/backup?side=local" download>Download local version</a><a href="/api/admin/mission-sync/backup?side=hosted" download>Download hosted version</a></div><div className="betaActions"><button type="button" disabled={busy || !canResolve} onClick={() => prepareResolution('local')}>Review using local version</button><button type="button" disabled={busy || !canResolve} onClick={() => prepareResolution('hosted')}>Review using hosted version</button></div>{!canResolve && <p>Open the synchronization world’s records and wait for both saved revision numbers before selecting a version.</p>}</div>}
    {resolution && <div className="betaNotice" role="group" aria-label="Confirm conflict resolution"><h4>Use the {resolution.side === 'local' ? 'local ShipOS' : 'hosted Echoboard'} version?</h4><p>{resolution.side === 'local' ? 'Your local version will replace the hosted synchronized records.' : 'The hosted version will replace this host’s synchronized records.'} Review applies to local revision <strong>{resolution.localRevision}</strong> and hosted revision <strong>{resolution.remoteRevision}</strong> in world <code>{resolution.worldId}</code>. Existing snapshots remain downloadable.</p>{revisionChanged && <p role="alert">A copy changed since you opened this confirmation. Cancel and review the latest versions again.</p>}<div className="betaActions"><button type="button" disabled={busy || revisionChanged} onClick={() => void act({ resolve: resolution.side, worldId: resolution.worldId, localRevision: resolution.localRevision, remoteRevision: resolution.remoteRevision }, 'The selected version was applied. Review synchronization status, then reload ShipOS if its records changed.', true)}>Confirm use {resolution.side} version</button><button type="button" disabled={busy} onClick={() => setResolution(null)}>Cancel</button></div></div>}
    {message && <p className="betaNotice" role="status">{message}</p>}
    <div className="betaActions"><button type="button" disabled={busy} onClick={downloadRecovery}>Download unsaved browser draft</button></div>
    <p className="betaMuted">Pausing this host stops synchronization but does not revoke the key’s private grant or erase records. Revoke private access from Echoboard’s relay-device settings when it is no longer needed.</p>
  </section>
}
