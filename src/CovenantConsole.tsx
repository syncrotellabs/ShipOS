import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { ReactNode } from 'react'
import type { CrewMember, PassengerFile } from './ShipOSPage'
import { CovenantDispatch, type CovenantTab } from './CovenantDispatch'
import { CovenantPeople } from './CovenantPeople'
import { bookingIssues, covenantPersonRelationships, reconcilePeople, reconcilePortraitContacts, validateCovenantState, type CovenantContract, type CovenantPerson, type CovenantState, type CovenantStop } from './covenant'
import { autoAssignCovenantTravelers, bridgeCovenantRecords, covenantBedReservations, covenantBeds, recordCovenantTraveler } from './covenantBridge'
import { portraitOptions } from './portraitCatalog'
import { Quarters } from './Quarters'
import { localApi } from './localState'
import { buildQuartersRows, type BedOwner, type BedScan, type QuartersState } from './quarters'

export const covenantWorldMismatch = (state: CovenantState, worldId: string) => Boolean(
  (state.vessel && state.vessel.worldId !== worldId) || (state.portraitCatalog && state.portraitCatalog.worldId !== worldId),
)

/** Resolve only an exact saved owner link; never substitute another person's face. */
export function covenantBedPortraitId(owner: BedOwner, people: readonly Pick<CovenantPerson, 'crewId' | 'passengerId' | 'portraitId'>[], crew: readonly { id: string; portraitId?: string }[], passengers: readonly { id: string; portraitId?: string }[], portraits: readonly { id: string }[]): string | undefined {
  const person = people.find(item => owner.kind === 'crew' ? item.crewId === owner.id : item.passengerId === owner.id)
  const portraitId = person ? person.portraitId : (owner.kind === 'crew' ? crew : passengers).find(item => item.id === owner.id)?.portraitId
  return portraitId && portraits.some(item => item.id === portraitId) ? portraitId : undefined
}

export function CovenantConsole(props: {
  state: CovenantState; setState: Dispatch<SetStateAction<CovenantState>>
  worldId: string; readOnly: boolean; hosted: boolean
  crew: CrewMember[]; setCrew: Dispatch<SetStateAction<CrewMember[]>>
  passengers: PassengerFile[]; setPassengers: Dispatch<SetStateAction<PassengerFile[]>>
  quarters: QuartersState; setQuarters: Dispatch<SetStateAction<QuartersState>>
  initialTab?: CovenantTab
  armada?: ReactNode
  contacts: { id: string; name: string; x: number; y: number; z: number; kind?: string }[]
  position: { x: number; y: number; z: number } | null
  shipName?: string; shipId?: string; cruiseSpeed: number
  portraits: { id: string; label: string }[]; portrait: (id?: string) => ReactNode
  onNavigate: (stop: CovenantStop) => Promise<boolean>
  onRecordPayout: (contract: CovenantContract) => void
  onOpenRecord: (person: CovenantPerson, kind: 'crew' | 'passenger') => void
  log: (system: string, entry: string) => void
}) {
  const [catalog, setCatalog] = useState<{ worldId: string; scans: BedScan[] } | null>(null)
  const [scanError, setScanError] = useState('')
  const [notice, setNotice] = useState('')
  const [clock, setClock] = useState(Date.now())
  const [tab, setTab] = useState<CovenantTab>(props.initialTab || 'dispatch')
  const [berthPersonId, setBerthPersonId] = useState<string | null>(null)
  const [requestedPerson, setRequestedPerson] = useState<{ id: string; sequence: number } | undefined>()
  const current = useRef(props)
  current.current = props
  const currentCatalog = useRef(catalog)
  currentCatalog.current = catalog
  useEffect(() => { setTab(props.initialTab || 'dispatch') }, [props.initialTab])
  useEffect(() => { setBerthPersonId(null); setRequestedPerson(undefined) }, [props.worldId])
  useEffect(() => { const timer = window.setInterval(() => setClock(Date.now()), 1000); return () => window.clearInterval(timer) }, [])
  useEffect(() => {
    let cancelled = false, busy = false
    setCatalog(null); setScanError('')
    const refresh = async () => {
      if (busy || !props.worldId) return
      busy = true
      try {
        const value = await localApi<{ worldId: string; scans: BedScan[] }>(`/api/quarters/beds?worldId=${encodeURIComponent(props.worldId)}`)
        if (!cancelled && value.worldId === props.worldId) { setCatalog(value); setScanError('') }
      } catch (error) { if (!cancelled) { setScanError((error as Error).message); setCatalog(null) } }
      finally { busy = false; if (!cancelled) setClock(Date.now()) }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 5000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [props.worldId])
  const state = reconcilePeople(props.state, props.crew, props.passengers)
  const mismatch = covenantWorldMismatch(state, props.worldId)
  const disabled = props.readOnly || mismatch
  const persist = (proposed: CovenantState, before: CovenantState, input: typeof props, passengers = input.passengers) => {
    if (input.readOnly || covenantWorldMismatch(input.state, input.worldId) || covenantWorldMismatch(proposed, input.worldId)) throw Error('This Covenant register is read-only or belongs to another game world.')
    for (const contract of proposed.contracts.filter(item => item.status === 'accepted' && before.contracts.find(old => old.id === item.id)?.status === 'offered')) {
      const observed = currentCatalog.current?.worldId === input.worldId ? currentCatalog.current.scans : []
      const original = before.contracts.find(item => item.id === contract.id)!
      const issues = bookingIssues(before, original, covenantBeds(input.worldId, before, observed, input.quarters, Date.now()))
      if (issues.length) throw Error(issues[0])
    }
    const linked = bridgeCovenantRecords(proposed, input.crew, passengers, before)
    const issues = validateCovenantState(linked.state)
    if (issues.length) throw Error(issues[0])
    // The existing state synchronizer submits all pending keys in one revisioned save.
    current.current = { ...input, state: linked.state, crew: linked.crew, passengers: linked.passengers }
    input.setState(linked.state); input.setCrew(linked.crew); input.setPassengers(linked.passengers)
  }
  const commit: Dispatch<SetStateAction<CovenantState>> = action => {
    const input = current.current
    const before = reconcilePeople(input.state, input.crew, input.passengers)
    persist(typeof action === 'function' ? action(before) : action, before, input)
  }
  const importPortraitContacts = (manual = false) => {
    const input = current.current
    if (input.readOnly || covenantWorldMismatch(input.state, input.worldId)) { if (manual) throw Error('This registry is read-only or belongs to another game world.'); return }
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(input.worldId) || ['unassigned-world', 'hosted-world'].includes(input.worldId)) { if (manual) throw Error('Wait for an opened mission world with a stable game identity before adding portrait contacts.'); return }
    const before = reconcilePeople(input.state, input.crew, input.passengers)
    const next = reconcilePortraitContacts(before, input.worldId, portraitOptions)
    if (next !== input.state) persist(next, before, input)
  }
  useEffect(() => {
    const input = current.current
    // Do not populate a newly granted, empty hosted world ahead of its first
    // local sync. Hosted-only captains can explicitly add the portrait library.
    if (input.hosted && !input.state.vessel && !input.state.people.length && !input.state.stops.length && !input.state.contracts.length && !input.crew.length && !input.passengers.length) return
    try { importPortraitContacts() } catch (error) { setNotice(`Portrait contacts were not added: ${(error as Error).message}`) }
  }, [props.state, props.crew, props.passengers, props.worldId, props.readOnly, props.hosted])
  const addTraveler = (person: CovenantPerson, kind: 'passenger' | 'patient') => {
    const input = current.current
    const before = reconcilePeople(input.state, input.crew, input.passengers)
    const result = recordCovenantTraveler(before, person, kind, input.passengers)
    persist(result.state, before, input, result.passengers)
    setNotice(`${person.name} now has a ${kind === 'patient' ? 'patient care' : 'passenger'} record. Assign a berth in Quarters & care when ready; no game character or booking was created.`)
  }
  const hire = (person: CovenantPerson) => {
    if (disabled) return
    commit(before => {
      const saved = before.people.find(item => item.id === person.id)
      if (!saved || saved.employment !== 'available') throw Error('This contact is no longer available for hire.')
      if (JSON.stringify(saved) !== JSON.stringify(person)) throw Error('This profile changed while you were reviewing the offer. Reopen hiring to review the current terms.')
      if (saved.history.length >= 200) throw Error('This contact’s history is full. Export their records before adding more activity.')
      if (before.contracts.some(contract => ['accepted', 'aboard'].includes(contract.status) && contract.personIds.includes(saved.id))) throw Error('Finish or cancel this person’s passenger booking before hiring them.')
      return { ...before, people: before.people.map(item => item.id === saved.id ? { ...item, employment: 'hired', history: [...item.history, { id: `hire-${crypto.randomUUID()}`, at: Date.now(), kind: 'hired', note: `Hired on a ${item.hireTerm} contract; ${item.rate.toLocaleString()} cr recorded rate. No game credits moved.` }] } : item) }
    })
    props.log('COVENANT', `Hired ${person.name} on a ${person.hireTerm} contract. No game action was sent.`)
    setNotice(`${person.name} is on the crew roster. Assign a crew berth in Quarters; NPC deployment remains a separate local review.`)
  }
  const settle = (contract: CovenantContract) => {
    const saved = current.current.state.contracts.find(item => item.id === contract.id)
    if (disabled || !saved || saved.settledAt) return
    if (saved.status !== 'completed') throw Error('Complete this contract before recording its payout.')
    commit(before => ({ ...before, contracts: before.contracts.map(item => item.id === saved.id ? { ...item, settledAt: Date.now() } : item) }))
    props.onRecordPayout(saved)
    setNotice(`${saved.payout.toLocaleString()} cr recorded in the ShipOS ledger only. Space Engineers credits were not changed.`)
  }
  const scans = catalog?.worldId === props.worldId ? catalog.scans : []
  const rows = buildQuartersRows(props.worldId, scans, props.quarters)
  const skipped = props.crew.filter(member => !state.people.some(person => person.crewId === member.id)).length + props.passengers.filter(file => !state.people.some(person => person.passengerId === file.id)).length
  const beds = covenantBeds(props.worldId, state, scans, props.quarters, clock).map(bed => ({ ...bed, label: rows.find(row => row.bed.id === bed.id)?.label || bed.id }))
  const berthPerson = state.people.find(person => person.id === berthPersonId)
  const berthOwner = berthPerson?.crewId && (berthPerson.employment === 'hired' || props.quarters.assignments.some(assignment => assignment.worldId === props.worldId && assignment.owner?.kind === 'crew' && assignment.owner.id === berthPerson.crewId))
    ? { kind: 'crew' as const, id: berthPerson.crewId }
    : berthPerson?.passengerId ? { kind: 'passenger' as const, id: berthPerson.passengerId } : undefined
  const openPerson = (kind: 'crew' | 'passenger', id: string) => {
    const person = state.people.find(item => kind === 'crew' ? item.crewId === id : item.passengerId === id)
    if (!person) { setNotice('This personnel record is not in the Covenant registry yet. Its bed assignment has been retained.'); return }
    setRequestedPerson({ id: person.id, sequence: Date.now() }); setTab('people')
  }
  const openQuarters = () => { setBerthPersonId(null); setTab('quarters') }
  const autoAssign = (shipId: string) => {
    const input = current.current
    if (input.readOnly || covenantWorldMismatch(input.state, input.worldId)) throw new Error('This register is read-only or belongs to another game world.')
    const before = reconcilePeople(input.state, input.crew, input.passengers)
    const observed = currentCatalog.current?.worldId === input.worldId ? currentCatalog.current.scans : []
    const result = autoAssignCovenantTravelers(input.worldId, shipId, before, observed, input.quarters, input.passengers)
    if (result.assigned.length) {
      current.current = { ...input, quarters: result.quarters }
      input.setQuarters(result.quarters)
    }
    return `${result.assigned.length} traveler${result.assigned.length === 1 ? '' : 's'} assigned; ${result.assigned.filter(item => item.overflow).length} using Crew overflow. ${result.unplaced.length ? `${result.unplaced.length} still need a free, functional, freshly scanned bed with the correct designation or open Crew overflow.` : 'No eligible unassigned travelers remain.'} Existing owners and booking reservations were kept. No game characters moved.`
  }
  return <>
    {skipped > 0 && <p className="betaNotice" role="alert">The Covenant registry is full. {skipped} existing personnel records remain available in legacy administration and have not been removed or imported.</p>}
    {notice && <p className="betaNotice" role="status">{notice}</p>}
    {mismatch && <p className="betaNotice" role="alert">This register belongs to another game world. Switch back to that world before changing its bookings.</p>}
    {scanError && <p className="betaNotice">Bed availability cannot be confirmed: {scanError}. Saved records are preserved; new berth bookings require a current scan.</p>}
    <CovenantDispatch state={state} setState={commit} worldId={props.worldId} readOnly={disabled} tab={tab} onTabChange={setTab}
      armada={props.armada}
      contacts={props.contacts} position={props.position} shipName={props.shipId ? props.shipName : scans[0]?.shipName || props.shipName} shipId={props.shipId || scans[0]?.shipId} cruiseSpeed={props.cruiseSpeed} beds={beds}
      onNavigate={stop => { void props.onNavigate(stop).then(ok => setNotice(ok ? `Projected course to ${stop.name}. The shared map and navigation LCD will display this destination.` : 'Could not publish this course. Check the game connection and navigation status.')).catch(error => setNotice(error.message)) }}
      onSettle={settle} onOpenQuarters={openQuarters}
      people={<CovenantPeople state={state} setState={commit} readOnly={disabled} portraits={props.portraits} portrait={props.portrait} passengers={props.passengers} requestedPerson={requestedPerson} onHire={hire} onOpenCrew={person => props.onOpenRecord(person, 'crew')} onOpenRecord={props.onOpenRecord} onAddTraveler={addTraveler} onImportPortraitContacts={() => importPortraitContacts(true)} onManageBerth={person => { setBerthPersonId(person.id); setTab('quarters') }} />}
      quarters={<>
        {berthPerson && <div className="covenantNotice covenantBerthContext"><h3>A berth for {berthPerson.name}</h3><p>{berthOwner ? 'Choose an empty bed and select Edit bed. This person is proposed as its owner; occupied beds keep their current owner. Nothing changes until you save and confirm any move.' : 'Hire this contact or add a passenger/patient record from their profile before assigning a berth.'}</p><div className="covenantActions"><button type="button" onClick={() => { setRequestedPerson({ id: berthPerson.id, sequence: Date.now() }); setTab('people') }}>Back to profile</button><button type="button" onClick={() => setBerthPersonId(null)}>Clear person focus</button></div></div>}
        <Quarters patientIds={state.people.filter(person => person.passengerId && covenantPersonRelationships(state, person, props.passengers).patient).map(person => person.passengerId!)} reservations={covenantBedReservations(props.worldId, state)} onAutoAssign={autoAssign} worldId={props.worldId} readOnly={disabled} hosted={props.hosted} state={props.quarters} setState={props.setQuarters} crew={props.crew} passengers={props.passengers} focusOwner={berthOwner} preferredShipId={state.vessel?.id} ownerAliases={state.people.filter(person => person.crewId && person.passengerId).map(person => [{ kind: 'crew', id: person.crewId! }, { kind: 'passenger', id: person.passengerId! }])} openPerson={openPerson} renderOwnerPortrait={owner => {
          const portraitId = !mismatch && covenantBedPortraitId(owner, state.people, props.crew, props.passengers, props.portraits)
          return portraitId ? props.portrait(portraitId) : null
        }} />
      </>}
    />
  </>
}
