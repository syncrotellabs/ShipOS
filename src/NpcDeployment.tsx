import { useEffect, useRef, useState } from 'react'
import { localApi, synchronize } from './localState'

export type NpcReceipt = { id: string; crewId: string; status: string; message: string; entityId?: string }
type DeploymentPlan = {
  version: 1; worldId: string; crewId: string; fingerprint: string; canRequest: boolean
  profile: { id: string; name: string; role: string; model: string; color: string } | null
  berth: { label: string; shipId: string; sectionLabel: string; designation: string | null } | null
  readiness: { available: boolean; reason: string }; blockers: string[]; warnings: string[]; previous: NpcReceipt | null
}

export function NpcDeployment(props: { worldId: string; crewId: string; close: () => void; onRequested: (receipt: NpcReceipt) => void }) {
  const [plan, setPlan] = useState<DeploymentPlan | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    let cancelled = false
    setPlan(null); setError('')
    void (async () => {
      await synchronize()
      const next = await localApi<DeploymentPlan>(`/api/admin/crew/plan?worldId=${encodeURIComponent(props.worldId)}&crewId=${encodeURIComponent(props.crewId)}`)
      if (!cancelled) setPlan(next)
    })().catch(reason => { if (!cancelled) setError((reason as Error).message) })
    return () => { cancelled = true }
  }, [props.worldId, props.crewId, refresh])
  const request = async () => {
    if (!plan?.canRequest || busy) return
    setBusy(true); setError('')
    try {
      const receipt = await localApi<NpcReceipt>('/api/admin/crew/spawn', { worldId: props.worldId, crewId: props.crewId, fingerprint: plan.fingerprint })
      if (mounted.current) { props.onRequested(receipt); setRefresh(value => value + 1) }
    } catch (reason) {
      if (mounted.current) { setError((reason as Error).message); setPlan(current => current ? { ...current, canRequest: false } : null) }
    } finally { if (mounted.current) setBusy(false) }
  }
  return <section className="shipOsPanel missionEditor" aria-label="NPC deployment review">
    <h3>NPC deployment review</h3>
    <p>This review uses the saved profile on this ShipOS helper. Check these values before creating a real NPC.</p>
    {error && <p role="alert">{error}</p>}
    {!plan && !error && <p role="status">Loading saved deployment plan…</p>}
    {plan && <>
      {plan.profile && <dl className="npcDeploymentDetails"><div><dt>Name</dt><dd>{plan.profile.name}</dd></div><div><dt>AiEnabled behavior</dt><dd>{plan.profile.role}</dd></div><div><dt>Model</dt><dd>{plan.profile.model}</dd></div><div><dt>Suit color</dt><dd><span className="npcSuitSwatch" style={{ backgroundColor: plan.profile.color }} />{plan.profile.color}</dd></div><div><dt>Assigned berth (record only)</dt><dd>{plan.berth ? `${plan.berth.label} · ${plan.berth.sectionLabel} · ${plan.berth.designation || 'Not designated'}` : 'No berth assigned'}</dd></div></dl>}
      <p>{plan.readiness.reason}</p>
      {plan.previous && <div role="status"><p><b>Previous deployment: {plan.previous.status}</b> — {plan.previous.message}</p>{plan.previous.entityId && <p>Created entity ID: {plan.previous.entityId}. This is a historical creation receipt, not live NPC tracking.</p>}</div>}
      {plan.blockers.length > 0 && <ul>{plan.blockers.map(item => <li key={item}>{item}</li>)}</ul>}
      <ul>{plan.warnings.map(item => <li key={item}>{item}</li>)}</ul>
      <p>Next: request deployment here, then type <code>/shipos crew approve</code> in game within two minutes. Use <code>/shipos crew cancel</code> to decline. Reviewing this panel does not spawn anything.</p>
    </>}
    <div className="betaActions"><button type="button" disabled={!plan?.canRequest || busy} onClick={() => void request()}>{busy ? 'Requesting…' : 'Request NPC · approve in game'}</button><button type="button" disabled={busy} onClick={() => setRefresh(value => value + 1)}>Refresh review</button><button type="button" disabled={busy} onClick={props.close}>Close review</button></div>
  </section>
}
