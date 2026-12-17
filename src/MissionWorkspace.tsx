import { useEffect, useState, type ReactNode, type Dispatch, type SetStateAction } from 'react'
import type { CrewMember, JobRecord } from './ShipOSPage'
import { hireContact, isHiredCrew, missionFromOpportunity, type MissionOpportunity } from './missions'
import { localApi } from './localState'
import { NpcDeployment } from './NpcDeployment'

type Section = 'overview' | 'missions' | 'people' | 'quarters' | 'ship' | 'comms' | 'records'
type Tool = 'captain' | 'firstOfficer' | 'crew' | 'flight' | 'engineering' | 'security' | 'medical' | 'steward' | 'surveyAid' | 'chronicle' | 'metagame' | 'bank'
type SpawnRequest = { id: string; crewId: string; status: string; message: string; entityId?: string }
const sectionNames: Record<Section, string> = { overview: 'Covenant dispatch', missions: 'Independent missions', people: 'Crew deployment', quarters: 'Covenant quarters', ship: 'Ship & supplies', comms: 'Assistant & comms', records: 'Records' }
const roleNames = { CREW: 'Crew companion', REPAIR: 'Repair helper', COMBAT: 'Combat helper', SCAVENGER: 'Scavenger' } as const

export function MissionWorkspace(props: {
  worldId: string; hosted: boolean; readOnly: boolean
  jobs: JobRecord[]; setJobs: Dispatch<SetStateAction<JobRecord[]>>
  crew: CrewMember[]; setCrew: Dispatch<SetStateAction<CrewMember[]>>
  opportunities: MissionOpportunity[]; balance: number; payroll: number
  portraits: { id: string; label: string }[]; portrait: (id?: string) => ReactNode
  renderTool: (tool: Tool) => ReactNode; route: (job: JobRecord) => void; settle: (job: JobRecord) => void
  openProfile: (member: CrewMember) => void; log: (system: string, entry: string) => void
  recordEditors: ReactNode
  dispatch?: (openCrew: () => void, initialTab: 'dispatch' | 'quarters' | 'people') => ReactNode
  requestedTool: { id: Tool | 'navigation' | 'telemetry' | 'logs'; sequence: number } | null
}) {
  const [section, setSection] = useState<Section>('overview')
  const [covenantTab, setCovenantTab] = useState<'dispatch' | 'people'>('dispatch')
  const [tool, setTool] = useState<Tool>('engineering')
  const [jobEdit, setJobEdit] = useState<JobRecord | null>(null)
  const [contactEdit, setContactEdit] = useState<CrewMember | null>(null)
  const [showHired, setShowHired] = useState(false)
  const [notice, setNotice] = useState('')
  const [deploymentId, setDeploymentId] = useState<string | null>(null)
  const [spawnState, setSpawnState] = useState<{ available: boolean; canRequest?: boolean; reason: string; requests: SpawnRequest[] }>({ available: false, reason: 'Checking the local game connection…', requests: [] })
  useEffect(() => {
    if (!props.requestedTool) return
    const id = props.requestedTool.id
    if (id === 'firstOfficer') setSection('missions')
    else if (id === 'crew') { setSection('overview'); setCovenantTab('people') }
    else if (id === 'captain') setSection('comms')
    else if (['chronicle', 'metagame', 'bank', 'logs'].includes(id)) { setTool(id === 'logs' ? 'chronicle' : id as Tool); setSection('records') }
    else { setTool(id === 'navigation' || id === 'telemetry' ? 'flight' : id as Tool); setSection('ship') }
  }, [props.requestedTool])
  useEffect(() => {
    if (props.hosted) return
    let cancelled = false
    const refresh = () => localApi<typeof spawnState>('/api/crew').then(value => { if (!cancelled) setSpawnState(value) }).catch(() => { if (!cancelled) setSpawnState(current => ({ ...current, available: false, reason: 'Update and run the local ShipOS helper to use NPC deployment.' })) })
    void refresh()
    const timer = window.setInterval(refresh, 3000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [props.hosted, props.worldId])
  const active = props.jobs.filter(job => !['Complete', 'On Hold'].includes(job.status))
  const hire = (member: CrewMember) => {
    try { props.setCrew(current => current.map(item => item.id === member.id ? hireContact(item) : item)) }
    catch (error) { setNotice((error as Error).message); return }
    props.log('CREW', `Hired ${member.name} as ${member.role}. NPC deployment is a separate, confirmed game action.`)
    setNotice(`${member.name} hired. Wage recorded in ShipOS; no in-game credits were moved. You can now request an NPC spawn.`)
  }
  const openOpportunity = (item: MissionOpportunity) => {
    if (item.action === 'mission') { setJobEdit(missionFromOpportunity(item)); setSection('missions') }
    else if (item.action === 'review') { setJobEdit(props.jobs.find(job => job.id === item.targetId) || null); setSection('missions') }
    else if (item.action === 'hire') { setSection('overview'); setCovenantTab('people') }
    else { setTool(item.action === 'telemetry' ? 'flight' : 'engineering'); setSection('ship') }
  }
  const newContact = (): CrewMember => ({ id: `crew-${crypto.randomUUID()}`, name: '', role: '', shift: 'Unassigned', status: 'Available for hire', clearance: 'Candidate', employment: 'available', rateMonthly: 0, credentials: [], notes: '', portraitId: props.portraits[0]?.id, npcRole: 'CREW', npcModel: 'Default_Astronaut', suitColor: '#75d69d' })
  const newMission = (): JobRecord => ({ id: `mission-${crypto.randomUUID()}`, title: '', client: '', route: '', destination: '', status: 'Prospect', payout: 0, departure: '', due: '', notes: '', createdAt: Date.now(), motivation: '', successCriteria: '' })
  return <section className="missionWorkspace" aria-label="Ship mission management">
    <nav className="missionNavigation" aria-label="Mission sections">{(Object.keys(sectionNames) as Section[]).map(id => <button type="button" key={id} aria-current={section === id ? 'page' : undefined} onClick={() => { setSection(id); setNotice(''); if (id === 'ship') setTool('engineering'); if (id === 'records') setTool('chronicle') }}>{sectionNames[id]}</button>)}</nav>
    {(section === 'overview' || section === 'quarters') && props.dispatch?.(() => { setSection('people'); setShowHired(true) }, section === 'quarters' ? 'quarters' : covenantTab)}
    <fieldset className="betaStoryFields" disabled={props.readOnly}>
    {notice && <p role="status" className="betaNotice">{notice}</p>}
    {section === 'overview' && <details className="missionAdvanced"><summary>Ship readiness & independent opportunities</summary>
      <div className="missionMetrics"><span><b>{active.length}</b> open missions</span><span><b>{props.crew.filter(isHiredCrew).length}</b> hired crew</span><span><b>{props.crew.filter(member => !isHiredCrew(member)).length}</b> available contacts</span><span><b>{props.balance.toLocaleString()} cr</b> ShipOS ledger</span></div>
      <header className="missionHeading"><h2>What can I do next?</h2><p>Actions based on your missions, contacts, ship readings, and recorded needs. Each one explains why it matters.</p></header>
      <div className="missionCards">{props.opportunities.map(item => <article key={item.id} className="shipOsPanel missionOpportunity"><small>{item.evidence}</small><h3>{item.title}</h3><p>{item.reason}</p><h4>Why should I care?</h4><p>{item.benefit}</p><button type="button" onClick={() => openOpportunity(item)}>{item.action === 'mission' ? 'Plan this mission' : item.action === 'hire' ? 'Review contacts' : 'Review next step'}</button></article>)}</div>
      {!props.opportunities.length && <p className="betaNotice">No outstanding recommendations. Add a mission or contact, or connect live telemetry to find destinations to inspect.</p>}
    </details>}
    {section === 'missions' && <>
      <header className="missionHeading"><h2>Missions</h2><p>Define the purpose, destination, and completion criteria before you depart.</p><button type="button" onClick={() => setJobEdit(newMission())}>New mission</button></header>
      {jobEdit && <form className="shipOsPanel missionEditor" onSubmit={event => {
        event.preventDefault(); if (!jobEdit.title.trim()) return
        const record = { ...jobEdit, title: jobEdit.title.trim() }
        props.setJobs(current => current.some(job => job.id === record.id) ? current.map(job => job.id === record.id ? record : job) : [record, ...current])
        props.log('MISSIONS', `Saved mission: ${record.title}`); setJobEdit(null)
      }}><h3>Mission plan</h3><div className="missionFormGrid">
        <label>Title<input required maxLength={120} value={jobEdit.title} onChange={event => setJobEdit({ ...jobEdit, title: event.target.value })} /></label>
        <label>Client / sponsor<input value={jobEdit.client} onChange={event => setJobEdit({ ...jobEdit, client: event.target.value })} /></label>
        <label>Destination<input value={jobEdit.destination} onChange={event => setJobEdit({ ...jobEdit, destination: event.target.value, destinationContactId: undefined })} /></label>
        <label>Status<select value={jobEdit.status} onChange={event => setJobEdit({ ...jobEdit, status: event.target.value as JobRecord['status'] })}>{['Prospect', 'Booked', 'Boarding', 'In Transit', 'Complete', 'On Hold'].map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Due date<input type="date" value={jobEdit.due} onChange={event => setJobEdit({ ...jobEdit, due: event.target.value })} /></label>
        <label>Recorded payout (not game credits)<input type="number" min="0" step="any" value={jobEdit.payout} onChange={event => setJobEdit({ ...jobEdit, payout: Math.max(0, Number(event.target.value)) })} /></label>
      </div><label>Why this mission matters<textarea value={jobEdit.motivation || ''} onChange={event => setJobEdit({ ...jobEdit, motivation: event.target.value })} /></label><label>Done when<textarea value={jobEdit.successCriteria || ''} onChange={event => setJobEdit({ ...jobEdit, successCriteria: event.target.value })} /></label><label>Notes / evidence<textarea value={jobEdit.notes} onChange={event => setJobEdit({ ...jobEdit, notes: event.target.value })} /></label><div className="betaActions"><button>Save mission</button><button type="button" onClick={() => setJobEdit(null)}>Cancel</button></div></form>}
      <div className="missionCards">{props.jobs.filter(job => job.id !== 'job-holding').map(job => <article className="shipOsPanel" key={job.id}><small>{job.status} · {job.client || 'Self-directed'}</small><h3>{job.title}</h3><p>{job.motivation || job.notes || 'Add a purpose for this mission.'}</p><p><b>Destination:</b> {job.destination || 'Not set'}</p><p><b>Done when:</b> {job.successCriteria || 'Not defined'}</p><div className="betaActions"><button type="button" onClick={() => setJobEdit(job)}>Open mission</button><button type="button" onClick={() => props.route(job)}>Set navigation target</button><button type="button" disabled={Boolean(job.settledAt) || job.payout <= 0} onClick={() => props.settle(job)}>{job.settledAt ? 'Settled' : 'Settle recorded payout'}</button></div></article>)}</div>
      <details className="missionAdvanced"><summary>Passenger manifests & detailed contract tools</summary>{props.renderTool('firstOfficer')}</details>
    </>}
    {section === 'people' && <>
      <header className="missionHeading"><h2>Contacts & crew</h2><p>A profile is a contact first. Hire them to your roster, then deploy their NPC through AiEnabled.</p><div className="betaActions"><button type="button" aria-pressed={!showHired} onClick={() => setShowHired(false)}>Available contacts</button><button type="button" aria-pressed={showHired} onClick={() => setShowHired(true)}>Hired crew</button><button type="button" onClick={() => setContactEdit(newContact())}>New contact</button></div></header>
      <p className="betaNotice">{props.hosted ? 'NPC spawning is local-only. Open the helper on your ShipOS computer; the website is a telemetry viewer, not a game-control channel.' : spawnState.reason} Wages are tracked in ShipOS only.</p>
      {deploymentId && !props.hosted && <NpcDeployment key={props.worldId + deploymentId} worldId={props.worldId} crewId={deploymentId} close={() => setDeploymentId(null)} onRequested={result => { setSpawnState(current => ({ ...current, requests: [result, ...current.requests.filter(item => item.id !== result.id)] })); setNotice(result.message) }} />}
      {contactEdit && <form className="shipOsPanel missionEditor" onSubmit={event => { event.preventDefault(); if (!contactEdit.name.trim() || !contactEdit.role.trim()) return; try { props.setCrew(current => current.some(member => member.id === contactEdit.id) ? current.map(member => member.id === contactEdit.id ? contactEdit : member) : [...current, contactEdit]) } catch (error) { setNotice((error as Error).message); return } props.log('CONTACTS', `Saved contact ${contactEdit.name}.`); setContactEdit(null) }}><h3>Contact profile</h3><div className="missionFormGrid">
        <label>Name<input required maxLength={80} value={contactEdit.name} onChange={event => setContactEdit({ ...contactEdit, name: event.target.value })} /></label>
        <label>Job / specialty<input required maxLength={120} value={contactEdit.role} onChange={event => setContactEdit({ ...contactEdit, role: event.target.value })} /></label>
        <label>Monthly wage<input type="number" min="0" step="any" value={contactEdit.rateMonthly || 0} onChange={event => setContactEdit({ ...contactEdit, rateMonthly: Math.max(0, Number(event.target.value)) })} /></label>
        <label>Portrait<select value={contactEdit.portraitId || ''} onChange={event => setContactEdit({ ...contactEdit, portraitId: event.target.value })}>{props.portraits.map(portrait => <option key={portrait.id} value={portrait.id}>{portrait.label}</option>)}</select></label>
        <label>AiEnabled behavior<select value={contactEdit.npcRole || 'CREW'} onChange={event => setContactEdit({ ...contactEdit, npcRole: event.target.value as CrewMember['npcRole'] })}>{Object.entries(roleNames).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
        <label>In-game model<select value={contactEdit.npcModel || 'Default_Astronaut'} onChange={event => setContactEdit({ ...contactEdit, npcModel: event.target.value as CrewMember['npcModel'] })}><option value="Default_Astronaut">Engineer</option><option value="Default_Astronaut_Female">Engineer (female)</option></select></label>
        <label>Suit color<input type="color" value={contactEdit.suitColor || '#75d69d'} onChange={event => setContactEdit({ ...contactEdit, suitColor: event.target.value })} /></label>
      </div><label>Qualifications (comma separated)<input value={contactEdit.credentials?.join(', ') || ''} onChange={event => setContactEdit({ ...contactEdit, credentials: event.target.value.split(',').map(value => value.trim()).filter(Boolean) })} /></label><label>Notes<textarea value={contactEdit.notes || ''} onChange={event => setContactEdit({ ...contactEdit, notes: event.target.value })} /></label><p>NPC parameters: name, helper behavior, engineer model, and suit color. Portraits, wages, and qualifications are records; they do not grant game abilities.</p><div className="betaActions"><button>Save contact</button><button type="button" onClick={() => setContactEdit(null)}>Cancel</button></div></form>}
      <div className="missionCards">{props.crew.filter(member => isHiredCrew(member) === showHired).map(member => {
        const request = spawnState.requests.find(item => item.crewId === member.id)
        return <article className="shipOsPanel missionContact" key={member.id}><div className="shipOsRecordIntro">{props.portrait(member.portraitId)}<div><small>{isHiredCrew(member) ? 'Hired crew' : 'Available contact'}</small><h3>{member.name}</h3><p>{member.role}</p></div></div><p>{member.notes}</p><p>{(member.rateMonthly || 0).toLocaleString()} cr/month · {roleNames[member.npcRole || 'CREW']}</p><p>{member.credentials?.join(' · ')}</p>{request && <p role="status"><b>{request.status}:</b> {request.message}</p>}<div className="betaActions"><button type="button" onClick={() => { setDeploymentId(null); setContactEdit({ ...member }) }}>Edit profile</button>{isHiredCrew(member) ? <button type="button" disabled={props.hosted || !spawnState.canRequest || Boolean(contactEdit)} onClick={() => setDeploymentId(member.id)}>Review NPC deployment</button> : <button type="button" onClick={() => hire(member)}>Hire contact</button>}<button type="button" onClick={() => props.openProfile(member)}>Full personnel file</button></div></article>
      })}</div>
      {!props.crew.some(member => isHiredCrew(member) === showHired) && <p className="betaNotice">{showHired ? 'No hired crew yet. Review available contacts to hire someone.' : 'No available contacts. Create a profile with a name, specialty, and NPC parameters.'}</p>}
      <details className="missionAdvanced"><summary>Payroll, watches & personnel administration · {props.payroll.toLocaleString()} cr/month</summary>{props.renderTool('crew')}</details>
    </>}
    {section === 'ship' && <><nav className="missionSubnav" aria-label="Ship tools">{([['flight', 'Navigation'], ['engineering', 'Engineering'], ['steward', 'Cargo & supplies'], ['security', 'Security'], ['medical', 'Medical'], ['surveyAid', 'Survey']] as [Tool, string][]).map(([id, label]) => <button type="button" key={id} aria-pressed={tool === id} onClick={() => setTool(id)}>{label}</button>)}</nav>{props.renderTool(tool)}</>}
    {section === 'comms' && props.renderTool('captain')}
    {section === 'records' && <><nav className="missionSubnav" aria-label="Record tools">{([['chronicle', 'Mission history'], ['bank', 'Ledger'], ['metagame', 'Profiles & planning']] as [Tool, string][]).map(([id, label]) => <button type="button" key={id} aria-pressed={tool === id} onClick={() => setTool(id)}>{label}</button>)}</nav>{props.renderTool(tool)}{props.recordEditors}</>}
    </fieldset>
  </section>
}
