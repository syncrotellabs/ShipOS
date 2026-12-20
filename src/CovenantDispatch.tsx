import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Covie } from './Covie'
import { CovenantCruisePlan } from './CovenantCruisePlan'
import { CovenantStopDuration } from './CovenantStopDuration'
import { nextDispatchStop, voyageTiming, timingDuration, cruisePlanLabel, cruiseBudgetMessage } from './covenantDispatchModel'
import {
  acceptContract, berthSupports, bookingIssues, canEditItinerary, COVENANT_LIMITS, COVENANT_TEMPLATES,
  generateBoard, routeLegs, transitionContract, validateCovenantState, setCruisePlan, setStopDuration,
  type CovenantBed, type CovenantContract, type CovenantService, type CovenantState,
  type CovenantStop, type CovenantVessel,
} from './covenant'
import './covenant.css'

export type CovenantTab = 'dispatch' | 'vessel' | 'itinerary' | 'manifest' | 'people' | 'quarters' | 'armada'
type Tab = CovenantTab
type MapContact = { id: string; name: string; x: number; y: number; z: number; kind?: string }
const tabs: [Tab, string][] = [['armada', 'Your armada'], ['dispatch', 'Dispatch'], ['vessel', 'Flagship & services'], ['itinerary', 'Itinerary'], ['manifest', 'Voyage manifest'], ['people', 'People & hiring'], ['quarters', 'Quarters & care']]
const services: Record<CovenantService, string> = { passenger: 'Passenger transport', medical: 'Medical transfers', freight: 'Freight & couriers', charter: 'Private charters', assistance: 'Rescue & assistance', specialist: 'Specialist work' }
const statusNames: Record<CovenantContract['status'], string> = { offered: 'Available request', accepted: 'Awaiting pickup', aboard: 'Aboard / in transit', completed: 'Completed', cancelled: 'Cancelled', declined: 'Declined' }
const activeContract = (contract: CovenantContract) => contract.status === 'accepted' || contract.status === 'aboard'
const distance = (from: CovenantStop, to: CovenantStop) => Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)
const distanceLabel = (meters: number) => meters >= 1000 ? `${(meters / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} km` : `${Math.round(meters).toLocaleString()} m`
const durationLabel = (seconds: number) => !Number.isFinite(seconds) || seconds < 0 ? 'Set cruise speed' : timingDuration(seconds / 60)
const money = (value: number) => `${value.toLocaleString()} cr`

export type CovenantDispatchProps = {
  state: CovenantState
  setState: Dispatch<SetStateAction<CovenantState>>
  worldId: string
  readOnly: boolean
  contacts: MapContact[]
  position: { x: number; y: number; z: number } | null
  shipName?: string
  shipId?: string
  cruiseSpeed: number
  beds: (CovenantBed & { label?: string })[]
  people: ReactNode
  quarters?: ReactNode
  armada?: ReactNode
  tab?: CovenantTab
  onTabChange?: (tab: CovenantTab) => void
  onNavigate: (stop: CovenantStop) => void
  onSettle: (contract: CovenantContract) => void
  onOpenQuarters: () => void
}

export function CovenantDispatch(props: CovenantDispatchProps) {
  const { state, readOnly } = props
  const [localTab, setLocalTab] = useState<Tab>('dispatch')
  const tab = props.tab || localTab
  const setTab = (value: Tab) => { setLocalTab(value); props.onTabChange?.(value) }
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null)
  const [serviceFilter, setServiceFilter] = useState('all')
  const [contactId, setContactId] = useState('')
  const [showCoordinates, setShowCoordinates] = useState(false)
  const [customStop, setCustomStop] = useState({ name: '', x: '', y: '', z: '' })
  const [confirmation, setConfirmation] = useState<{ id: string; status: 'completed' | 'cancelled' } | null>(null)
  const initialVessel = (): CovenantVessel => ({ id: props.shipId || '', worldId: props.worldId, name: props.shipName || '', captain: '', homePort: '', services: ['passenger', 'freight'], available: false, cargoCapacityKg: 0 })
  const [vesselDraft, setVesselDraft] = useState<CovenantVessel>(() => state.vessel || initialVessel())
  useEffect(() => { setVesselDraft(state.vessel || initialVessel()) }, [state.vessel, props.worldId, props.shipId, props.shipName])
  useEffect(() => { setNotice(null); setConfirmation(null) }, [props.worldId])

  const mutate = (action: (current: CovenantState) => CovenantState, success: string) => {
    if (readOnly) return
    try {
      props.setState(current => {
        const next = action(current)
        const issues = validateCovenantState(next)
        if (issues.length) throw new Error(issues[0])
        return next
      })
      setNotice({ message: success })
    } catch (error) { setNotice({ message: error instanceof Error ? error.message : 'This change could not be saved.', error: true }) }
  }
  const editableRoute = canEditItinerary(state)
  const active = state.contracts.filter(activeContract)
  const offers = state.contracts.filter(contract => contract.status === 'offered')
  const closed = state.contracts.filter(contract => ['completed', 'cancelled'].includes(contract.status))
  const hired = state.people.filter(person => person.employment === 'hired')
  const availableBeds = props.beds.filter(bed => bed.confirmed && bed.functional && !bed.ownerPersonId)
  const passengerBeds = availableBeds.filter(bed => bed.designation === 'passenger' && bed.passengerAvailable !== false)
  const medicalBeds = availableBeds.filter(bed => bed.designation === 'medical')
  const crewOverflowBeds = availableBeds.filter(bed => bed.designation === 'crew' && bed.passengerAvailable !== false)
  const timing = voyageTiming(state.stops, props.cruiseSpeed)
  const totalDistance = timing.distanceMeters
  const cruise = props.cruiseSpeed > 0 ? props.cruiseSpeed : 0
  const nextStop = nextDispatchStop(state)
  const mapContacts = props.contacts.filter(contact => [contact.x, contact.y, contact.z].every(Number.isFinite)).sort((a, b) => a.name.localeCompare(b.name))
  const routeReady = Boolean(state.vessel && state.stops.length >= 2)

  const replaceStops = (stops: CovenantStop[], message: string) => mutate(current => {
    if (!canEditItinerary(current)) throw new Error('Finish or cancel active bookings before changing their itinerary.')
    if (JSON.stringify(current.stops) !== JSON.stringify(state.stops)) throw new Error('The itinerary changed in another view. Review the latest stops and try again.')
    if (stops.length > COVENANT_LIMITS.stops) throw new Error(`An itinerary can contain up to ${COVENANT_LIMITS.stops} stops.`)
    return { ...current, stops, contracts: current.contracts.map(contract => contract.status === 'offered' ? { ...contract, status: 'declined' as const, closedAt: Date.now() } : contract) }
  }, message)
  const addStop = (stop: Omit<CovenantStop, 'id' | 'dwellMinutes'>) => {
    if (!stop.name.trim() || ![stop.x, stop.y, stop.z].every(Number.isFinite)) { setNotice({ message: 'Give this stop a name and three valid coordinates.', error: true }); return }
    replaceStops([...state.stops, { ...stop, name: stop.name.trim().slice(0, 120), id: `cv-stop-${crypto.randomUUID()}`, dwellMinutes: 120 }], `${stop.name} added with a two-hour stopover. Adjust its duration whenever you like; refresh dispatch when the route is ready.`)
  }
  const navigate = (stop?: CovenantStop) => {
    if (readOnly || !stop) return
    try {
      props.onNavigate(stop)
      setNotice({ message: `Requesting a shared course to ${stop.name}… This is a projected flight path, not autopilot.` })
    } catch (error) { setNotice({ message: error instanceof Error ? error.message : 'The course could not be requested.', error: true }) }
  }
  const confirmTransition = (contract: CovenantContract, status: 'aboard' | 'completed' | 'cancelled') => {
    mutate(current => transitionContract(current, contract.id, status), status === 'aboard' ? `${contract.title} marked aboard. This records a pickup; no game character was spawned.` : status === 'completed' ? `${contract.title} completed. Berths released; payout still requires explicit settlement.` : `${contract.title} cancelled. Reserved capacity has been released.`)
    setConfirmation(null)
  }
  const renderContract = (contract: CovenantContract) => {
    const people = contract.personIds.map(id => state.people.find(person => person.id === id)).filter(Boolean)
    const stop = state.stops.find(item => item.id === (contract.status === 'accepted' ? contract.originStopId : contract.destinationStopId))
    const berthWarnings = activeContract(contract) ? contract.reservedBeds.flatMap(reservation => {
      const bed = props.beds.find(item => item.id === reservation.bedId)
      const expected = contract.personIds.indexOf(reservation.personId) < contract.medicalBeds ? 'medical' : 'passenger'
      const name = bed?.label || `Bed ${reservation.bedId}`
      if (!bed) return [`${name}: no longer found on the registered ship.`]
      if (!bed.confirmed) return [`${name}: a current scan has not confirmed this berth.`]
      if (!bed.functional) return [`${name}: this reserved berth is not functional.`]
      if (!berthSupports(bed, expected, true)) return [`${name}: its designation changed; this booking needs a ${expected} berth.`]
      if (bed.ownerPersonId && bed.ownerPersonId !== reservation.personId) return [`${name}: this berth has been assigned to another person.`]
      return []
    }) : []
    return <article className="covenantBooking" key={contract.id}>
      <header><div><small className="covenantEyebrow">{services[contract.family]}</small><h3>{contract.title}</h3></div><span className="covenantStatus">{statusNames[contract.status]}</span></header>
      <p>{contract.originName} <span aria-label="to">→</span> {contract.destinationName}</p>
      <div className="covenantBookingDetails"><span>{people.length} traveler{people.length === 1 ? '' : 's'}</span>{contract.cargoKg > 0 && <span>{contract.cargoKg.toLocaleString()} kg freight</span>}<span>{money(contract.payout)} recorded payout</span>{contract.requiredSpecialty && <span>Requires {contract.requiredSpecialty}</span>}</div>
      {contract.reservedBeds.length > 0 && <ul className="covenantBerths" aria-label="Reserved berths">{contract.reservedBeds.map(reservation => <li key={reservation.personId}>{state.people.find(person => person.id === reservation.personId)?.name || 'Traveler'} · {props.beds.find(bed => bed.id === reservation.bedId)?.label || `Bed ${reservation.bedId}`}{props.beds.find(bed => bed.id === reservation.bedId)?.designation === 'crew' ? ' · Crew overflow' : ''}</li>)}</ul>}
      {berthWarnings.length > 0 && <div className="covenantStack"><ul className="covenantIssues" aria-label="Reserved berth warnings">{berthWarnings.map(warning => <li key={warning}>{warning}</li>)}</ul><p className="covenantMuted">Your booking is preserved. Review these berths before continuing.</p><div><button type="button" onClick={props.onOpenQuarters}>Review Quarters</button></div></div>}
      {confirmation?.id === contract.id ? <div className="covenantConfirmation" role="group" aria-label="Confirm booking update"><p>{confirmation.status === 'completed' ? `Confirm everyone and all cargo for “${contract.title}” have reached ${contract.destinationName}. ShipOS does not verify boarding or delivery in the game.` : `Cancel “${contract.title}”? Its reserved berths and cargo capacity will be released. Its history is kept.`}</p><div className="covenantActions"><button type="button" disabled={readOnly} onClick={() => confirmTransition(contract, confirmation.status)}>Confirm {confirmation.status === 'completed' ? 'delivery' : 'cancellation'}</button><button type="button" className="covenantQuiet" onClick={() => setConfirmation(null)}>Keep as is</button></div></div> : <div className="covenantActions">
        {activeContract(contract) && <button type="button" disabled={readOnly || !stop} onClick={() => navigate(stop)}>{contract.status === 'accepted' ? 'Project pickup route' : 'Project delivery route'}</button>}
        {contract.status === 'accepted' && <button type="button" className="covenantPrimary" disabled={readOnly} onClick={() => confirmTransition(contract, 'aboard')}>Confirm pickup / aboard</button>}
        {contract.status === 'aboard' && <button type="button" className="covenantPrimary" disabled={readOnly} onClick={() => setConfirmation({ id: contract.id, status: 'completed' })}>Confirm delivery</button>}
        {activeContract(contract) && <button type="button" className="covenantQuiet" disabled={readOnly} onClick={() => setConfirmation({ id: contract.id, status: 'cancelled' })}>Cancel booking</button>}
        {contract.status === 'completed' && <button type="button" disabled={readOnly || Boolean(contract.settledAt)} onClick={() => { if (readOnly || contract.settledAt) return; try { props.onSettle(contract) } catch (error) { setNotice({ message: error instanceof Error ? error.message : 'The payout could not be recorded.', error: true }) } }}>{contract.settledAt ? 'Payout recorded' : `Settle ${money(contract.payout)} to ShipOS ledger`}</button>}
      </div>}
    </article>
  }

  const timingSummary = <div className="covenantPanel" aria-label="Cruise timing outlook">
    <div className="covenantHeading"><div><span className="covenantEyebrow">Your pace, Captain</span><h3>{cruisePlanLabel(state.cruisePlan)}</h3><p className="covenantMuted">{cruiseBudgetMessage(state.cruisePlan, timing.totalMinutes)}</p></div>{tab !== 'itinerary' && <button type="button" onClick={() => setTab('itinerary')}>Plan cruise duration</button>}</div>
    {state.stops.length > 0 && <div className="covenantRouteTotals"><span>Flight estimate: <strong>{timing.flightMinutes === null ? 'Not estimated' : timingDuration(timing.flightMinutes)}</strong></span><span>All stopovers: <strong>{timingDuration(timing.stopMinutes)}</strong></span><span>Route + stays: <strong>{timing.totalMinutes === null ? 'Not estimated' : timingDuration(timing.totalMinutes)}</strong></span></div>}
    {state.stops.length > 0 && <p className="covenantMuted">Includes stays at every listed stop, including departure and final port. Flight time assumes a constant cruise speed, without acceleration, docking, or detours. This does not change your live course or LCD ETA.</p>}
  </div>

  return <section className="covenant" aria-label="Covenant Space Flight Control">
    <header className="covenantHero"><div className="covenantHeroCopy"><span className="covenantEyebrow">Covenant Space Flight Control · armada command</span><div className="covenantHeroBrand"><h2>Your armada. A whole lot of possibility.</h2><span className={`covenantStatus ${state.vessel?.available ? 'isAvailable' : ''}`}>{state.vessel?.available ? 'Flagship available for work' : state.vessel ? 'Flagship off duty' : 'Flagship registration pending'}</span></div><p>Your friendly neighborhood armada manager. You command the ships; we keep the people, plans, and paperwork together.</p><p className="covenantQuote">“{active.length ? 'Bookings filed. Clipboard secured. Please also secure the passengers.' : offers.length ? 'The requests are in, Commander. The paperwork is almost taller than me.' : 'You run the armada. I have a very important clipboard.'}” <span>— Covie, dispatch</span></p></div><Covie className="covenantCovie" /></header>
    <nav className="covenantTabs" aria-label="Covenant sections">{tabs.map(([id, label]) => <button type="button" key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => { setTab(id); setConfirmation(null) }}>{label}{id === 'manifest' && active.length > 0 ? ` · ${active.length}` : ''}</button>)}</nav>
    {readOnly && <p className="covenantNotice">Read-only operator view. Registration, bookings, navigation, and payments cannot be changed.</p>}
    {notice && <div role={notice.error ? 'alert' : 'status'} className={`covenantNotice ${notice.error ? 'isError' : ''}`}>{notice.message}</div>}
    {tab === 'itinerary' && <p className="covenantNotice">Map contacts, especially planet centers, are planning references—not verified landing or docking sites. Use a surveyed GPS point for an actual approach.</p>}

    {tab === 'dispatch' && <>
      {timingSummary}
      <div className="covenantMetrics"><div className="covenantMetric"><b>{state.vessel?.name || 'No vessel'}</b><span>Registered vessel</span></div><div className="covenantMetric"><b>{state.stops.length}</b><span>Filed stops</span></div><div className="covenantMetric"><b>{active.length}</b><span>Active bookings</span></div><div className="covenantMetric"><b>{hired.length}</b><span>Hired crew</span></div></div>
      {!state.vessel ? <div className="covenantEmpty"><h3>Captain, let’s get your ship on the board.</h3><p>Register the vessel and services you offer. Then file at least two stops to find requests along your route.</p><button type="button" className="covenantPrimary" onClick={() => setTab('vessel')}>Register your vessel</button></div> : !routeReady ? <div className="covenantEmpty"><h3>Where are we headed?</h3><p>Add your departure and destination. Intermediate stops create more pickup and delivery opportunities.</p><button type="button" className="covenantPrimary" onClick={() => setTab('itinerary')}>File an itinerary</button></div> : <>
        <div className="covenantPanel"><div className="covenantHeading"><div><span className="covenantEyebrow">Filed voyage</span><h3>{state.stops[0].name} → {state.stops[state.stops.length - 1].name}</h3><p className="covenantMuted">{distanceLabel(totalDistance)} · {timing.totalMinutes === null ? 'Not estimated' : timingDuration(timing.totalMinutes)} flight and all stopovers · {cruise || '—'} m/s cruise</p></div><div className="covenantActions"><button type="button" onClick={() => setTab('itinerary')}>Review itinerary</button>{nextStop && <button type="button" disabled={readOnly} onClick={() => navigate(nextStop)}>Project {nextStop.name}</button>}</div></div></div>
        {!state.vessel.available && <div className="covenantEmpty"><h3>You’re off duty.</h3><p>Your existing bookings remain on the manifest. Go available when you want new requests.</p><button type="button" className="covenantPrimary" disabled={readOnly} onClick={() => mutate(current => ({ ...current, vessel: current.vessel ? { ...current.vessel, available: true } : null }), 'You are now available for work. Refresh the board to find requests.')}>Go available for work</button></div>}
        <div className="covenantHeading"><div><h3>Work along your route</h3><p className="covenantMuted">Fictional local requests, matched to your stops and offered services. No live player marketplace.</p></div><div className="covenantActions"><label className="covenantFilter">Service<select value={serviceFilter} onChange={event => setServiceFilter(event.target.value)}><option value="all">All services</option>{Object.entries(services).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label><button type="button" className="covenantPrimary" disabled={readOnly || !state.vessel.available} onClick={() => mutate(current => generateBoard(current), 'Dispatch board refreshed. Existing bookings and contact histories are preserved.')}>{offers.length ? 'Refresh requests' : 'Find route requests'}</button></div></div>
        <div className="covenantBoard">{offers.filter(contract => serviceFilter === 'all' || contract.family === serviceFilter).map(contract => {
          const issues = bookingIssues(state, contract, props.beds)
          const client = state.people.find(person => person.id === contract.clientId)
          return <article key={contract.id} className="covenantOffer"><header><small>{services[contract.family]}</small><strong>{money(contract.payout)}</strong></header><h3>{contract.title}</h3><p>{contract.description}</p><div className="covenantOfferRoute"><span>Pickup → delivery</span>{contract.originName} → {contract.destinationName}</div><div className="covenantOfferReason"><b>Why this fits:</b> {contract.reason}</div><ul className="covenantRequirements">{contract.personIds.length > 0 && <li>{contract.personIds.length} traveler{contract.personIds.length === 1 ? '' : 's'} · {contract.medicalBeds ? `${contract.medicalBeds} medical berth${contract.medicalBeds === 1 ? '' : 's'}` : 'passenger berths required'}</li>}{contract.cargoKg > 0 && <li>{contract.cargoKg.toLocaleString()} kg declared cargo capacity</li>}{contract.requiredSpecialty && <li>Hired {contract.requiredSpecialty} required</li>}{client && <li>Client: {client.name}</li>}</ul>{issues.length > 0 && <ul className="covenantIssues" aria-label="Booking requirements not met">{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}<div className="covenantActions"><button type="button" className="covenantPrimary" disabled={readOnly || issues.length > 0} onClick={() => mutate(current => acceptContract(current, contract.id, props.beds), `${contract.title} booked. Capacity reserved for its route legs; open the manifest for pickup.`)}>Accept booking</button><button type="button" className="covenantQuiet" disabled={readOnly} onClick={() => mutate(current => transitionContract(current, contract.id, 'declined'), 'Request declined. The contact remains in your directory.')}>Decline</button></div></article>
        })}</div>
        {!offers.some(contract => serviceFilter === 'all' || contract.family === serviceFilter) && <p className="covenantMuted">No requests in this view. {offers.length ? 'Try another service filter.' : 'Go available and find route requests to populate the board.'}</p>}
        <details className="covenantDisclosure"><summary>{COVENANT_TEMPLATES.length} request templates across six services</summary><p>{COVENANT_TEMPLATES.map(template => template.title).join(' · ')}. Offers vary by route, travelers, requirements, and payout.</p></details>
      </>}
    </>}

    {tab === 'vessel' && <div className="covenantColumns"><form className="covenantPanel" onSubmit={event => { event.preventDefault(); mutate(current => {
      if (!vesselDraft.name.trim() || !vesselDraft.id.trim()) throw new Error('Enter a vessel name and its telemetry ship ID.')
      if (vesselDraft.worldId !== props.worldId) throw new Error('Register this vessel in the current world.')
      if (current.vessel && current.vessel.id !== vesselDraft.id && !canEditItinerary(current)) throw new Error('Finish or cancel active bookings before changing vessels.')
      if (active.length && vesselDraft.cargoCapacityKg < Math.max(...state.stops.slice(1).map((_, index) => active.filter(contract => { const from = state.stops.findIndex(stop => stop.id === contract.originStopId), to = state.stops.findIndex(stop => stop.id === contract.destinationStopId); return index >= from && index < to }).reduce((sum, contract) => sum + contract.cargoKg, 0)), 0)) throw new Error('Cargo capacity cannot be reduced below your active bookings.')
      return { ...current, vessel: { ...vesselDraft, name: vesselDraft.name.trim(), id: vesselDraft.id.trim(), captain: vesselDraft.captain.trim(), homePort: vesselDraft.homePort.trim(), cargoCapacityKg: Math.max(0, Math.min(COVENANT_LIMITS.cargoKg, vesselDraft.cargoCapacityKg)) } }
    }, 'Vessel registration saved. Capacity and services are now used for dispatch matching.') }}><h3>{state.vessel ? 'Vessel registration' : 'Register your vessel'}</h3><fieldset disabled={readOnly} className="covenantStack"><div className="covenantFormGrid"><label>Vessel name<input required maxLength={120} value={vesselDraft.name} onChange={event => setVesselDraft({ ...vesselDraft, name: event.target.value })} /></label><label>Captain / operator<input required maxLength={120} value={vesselDraft.captain} onChange={event => setVesselDraft({ ...vesselDraft, captain: event.target.value })} /></label><label>Home port<input maxLength={120} value={vesselDraft.homePort} onChange={event => setVesselDraft({ ...vesselDraft, homePort: event.target.value })} /></label><label>Cargo capacity offered (kg)<input type="number" min="0" max={COVENANT_LIMITS.cargoKg} step="1" value={vesselDraft.cargoCapacityKg} onChange={event => setVesselDraft({ ...vesselDraft, cargoCapacityKg: Math.max(0, Number(event.target.value)) })} /></label><label>Telemetry ship ID<input required maxLength={120} value={vesselDraft.id} onChange={event => setVesselDraft({ ...vesselDraft, id: event.target.value })} /></label></div>{props.shipId && <button type="button" className="covenantQuiet" onClick={() => setVesselDraft({ ...vesselDraft, id: props.shipId!, name: props.shipName || vesselDraft.name })}>Use current telemetry vessel</button>}<fieldset><legend>Services offered</legend><div className="covenantServiceGrid">{(Object.keys(services) as CovenantService[]).map(service => <label className="covenantCheck" key={service}><input type="checkbox" checked={vesselDraft.services.includes(service)} onChange={event => setVesselDraft({ ...vesselDraft, services: event.target.checked ? [...vesselDraft.services, service] : vesselDraft.services.filter(item => item !== service) })} />{services[service]}</label>)}</div></fieldset><label className="covenantCheck"><input type="checkbox" checked={vesselDraft.available} onChange={event => setVesselDraft({ ...vesselDraft, available: event.target.checked })} />Available for new work</label><div className="covenantActions"><button className="covenantPrimary">Save registration</button>{state.vessel && <button type="button" className="covenantQuiet" onClick={() => setVesselDraft(state.vessel!)}>Discard unsaved edits</button>}</div></fieldset></form><aside className="covenantStack"><div className="covenantPanel"><h3>Real beds. Clear limits.</h3><p><strong>{passengerBeds.length}</strong> usable, unassigned passenger berths<br /><strong>{medicalBeds.length}</strong> usable, unassigned medical berths<br /><strong>{crewOverflowBeds.length}</strong> spare Crew bunks shared by passenger / patient overflow</p><p className="covenantMuted">Capacity comes from confirmed, functional beds on the registered ship. Existing owners and Captain’s quarters are protected. Empty Crew bunks provide shared overflow after designated berths. Reservations are checked for overlapping route legs.</p><button type="button" onClick={props.onOpenQuarters}>Manage bed designations</button></div><div className="covenantDisclosure">Cargo capacity is your declared planning limit, not measured free inventory space. Medical beds are ordinary beds designated Medical. Listed crew skills are records, not added game abilities.</div></aside></div>}

    {tab === 'itinerary' && <div className="covenantStack"><div className="covenantHeading"><div><h3>Build your cruise</h3><p className="covenantMuted">Choose your time away first, then add places at your own pace. Stops run in order; bookings reserve space between pickup and delivery.</p></div><button type="button" onClick={() => setTab('dispatch')}>Back to dispatch</button></div><CovenantCruisePlan key={props.worldId} plan={state.cruisePlan} readOnly={readOnly} onSave={(plan, expectedPlan) => { if (readOnly) throw new Error('This view is read-only.'); props.setState(current => setCruisePlan(current, plan, expectedPlan)) }} />{timingSummary}{!editableRoute && <p className="covenantNotice">Stop locations and order are locked while bookings are awaiting pickup or aboard. Cruise duration and stopover lengths remain flexible. Finish or cancel bookings before changing locations.</p>}<div className="covenantColumns"><div className="covenantPanel"><ol className="covenantSteps">{state.stops.map((stop, index) => <li key={stop.id} className="covenantStop"><div><div className="covenantStopHeader"><strong>{stop.name}</strong><div className="covenantActions"><button type="button" disabled={readOnly} onClick={() => navigate(stop)}>Project route</button><button type="button" disabled={readOnly || !editableRoute || index === 0} aria-label={`Move ${stop.name} earlier`} onClick={() => { const stops = [...state.stops]; [stops[index - 1], stops[index]] = [stops[index], stops[index - 1]]; replaceStops(stops, 'Stop order updated. Refresh dispatch requests for the new route.') }}>↑</button><button type="button" disabled={readOnly || !editableRoute || index === state.stops.length - 1} aria-label={`Move ${stop.name} later`} onClick={() => { const stops = [...state.stops]; [stops[index], stops[index + 1]] = [stops[index + 1], stops[index]]; replaceStops(stops, 'Stop order updated. Refresh dispatch requests for the new route.') }}>↓</button><button type="button" className="covenantQuiet" disabled={readOnly || !editableRoute} onClick={() => replaceStops(state.stops.filter(item => item.id !== stop.id), `${stop.name} removed from the itinerary.`)}>Remove</button></div></div><div className="covenantStopDetails"><span>XYZ {stop.x.toFixed(0)} / {stop.y.toFixed(0)} / {stop.z.toFixed(0)}</span></div><CovenantStopDuration key={`${props.worldId}:${stop.id}`} stopId={stop.id} name={stop.name} minutes={stop.dwellMinutes} readOnly={readOnly} onSave={(minutes, expectedMinutes) => { if (readOnly) throw new Error('This view is read-only.'); props.setState(current => setStopDuration(current, stop.id, minutes, expectedMinutes)) }} />{index > 0 && <p className="covenantMuted">{distanceLabel(distance(state.stops[index - 1], stop))} from previous stop · {durationLabel(cruise ? distance(state.stops[index - 1], stop) / cruise : Infinity)} flight</p>}</div></li>)}</ol>{!state.stops.length && <p className="covenantMuted">No stops filed yet. Your cruise plan can be saved now; add locations when you are ready.</p>}<div className="covenantRouteTotals"><strong>{distanceLabel(totalDistance)}</strong><span>{timing.totalMinutes === null ? 'Not estimated yet' : timingDuration(timing.totalMinutes)} including all listed stopovers</span></div><p className="covenantMuted">ETA assumes a constant {cruise || 'configured'} m/s cruise speed. No acceleration, braking, obstacles, or autopilot are modeled.</p></div><aside className="covenantPanel"><h3>Add a stop</h3><fieldset disabled={readOnly || !editableRoute} className="covenantStack"><form className="covenantAddStop" onSubmit={event => { event.preventDefault(); const contact = mapContacts.find(item => item.id === contactId); if (contact) { addStop({ name: contact.name, x: contact.x, y: contact.y, z: contact.z, contactId: contact.id }); setContactId('') } }}><label>Map contact or GPS<select value={contactId} onChange={event => setContactId(event.target.value)} required><option value="">Choose a known location</option>{mapContacts.map(contact => <option key={contact.id} value={contact.id}>{contact.name}{contact.kind ? ` · ${contact.kind}` : ''}</option>)}</select></label><button type="submit" disabled={!contactId}>Add stop</button></form><button type="button" disabled={!props.position} onClick={() => { if (props.position) addStop({ name: state.stops.length ? 'Current ship position' : 'Departure · current position', ...props.position }) }}>Add current position</button><button type="button" className="covenantQuiet" aria-expanded={showCoordinates} onClick={() => setShowCoordinates(!showCoordinates)}>{showCoordinates ? 'Hide' : 'Enter'} coordinates</button>{showCoordinates && <form className="covenantStack" onSubmit={event => { event.preventDefault(); if ([customStop.x, customStop.y, customStop.z].some(value => !value.trim())) return; addStop({ name: customStop.name, x: Number(customStop.x), y: Number(customStop.y), z: Number(customStop.z) }); setCustomStop({ name: '', x: '', y: '', z: '' }) }}><label>Location name<input required maxLength={120} value={customStop.name} onChange={event => setCustomStop({ ...customStop, name: event.target.value })} /></label>{(['x', 'y', 'z'] as const).map(axis => <label key={axis}>{axis.toUpperCase()} coordinate<input type="number" step="any" required value={customStop[axis]} onChange={event => setCustomStop({ ...customStop, [axis]: event.target.value })} /></label>)}<button type="submit">Add coordinates</button></form>}</fieldset></aside></div>{state.stops.length > 1 && <div className="covenantPanel"><h3>Capacity by route leg</h3><div className="covenantTableWrap"><table><thead><tr><th>Route leg</th><th>Passenger berths booked</th><th>Medical berths booked</th><th>Shared Crew overflow</th><th>Cargo booked</th></tr></thead><tbody>{routeLegs(state, props.beds).map(leg => <tr key={leg.to.id}><td>{leg.from.name} → {leg.to.name}</td><td>{leg.passengers - leg.passengerOverflow} / {leg.passengerCapacity}</td><td>{leg.medicalBeds - leg.medicalOverflow} / {leg.medicalCapacity}</td><td>{leg.passengerOverflow + leg.medicalOverflow} / {leg.crewOverflowCapacity}</td><td>{leg.cargoKg.toLocaleString()} / {leg.cargoCapacityKg.toLocaleString()} kg</td></tr>)}</tbody></table></div><p className="covenantMuted">Berths can be reused after drop-off on non-overlapping legs. Shared Crew overflow is counted once, across both passengers and patients. Occupied beds remain protected.</p></div>}</div>}

    {tab === 'manifest' && <div className="covenantStack"><div className="covenantHeading"><div><h3>Voyage manifest</h3><p className="covenantMuted">Confirm pickups and deliveries yourself. Nothing here spawns NPCs, flies the ship, or transfers game credits.</p></div><button type="button" onClick={() => setTab('dispatch')}>Find more work</button></div><div className="covenantManifest">{active.map(renderContract)}</div>{!active.length && <div className="covenantEmpty"><h3>No active bookings</h3><p>Accept a request from dispatch to reserve berths or cargo space for its route legs.</p><button type="button" onClick={() => setTab('dispatch')}>Open dispatch board</button></div>}{closed.length > 0 && <details className="covenantManifestHistory"><summary>Completed and cancelled bookings · {closed.length}</summary><div className="covenantManifest">{[...closed].reverse().map(renderContract)}</div></details>}</div>}
    {tab === 'people' && <div className="covenantPeopleSlot">{props.people}</div>}
    {tab === 'armada' && <div>{props.armada || <p>Open Fleet telemetry to register your tagged vessels.</p>}</div>}
    {tab === 'quarters' && <div className="covenantQuartersSlot">{props.quarters}</div>}
    <details className="covenantDisclosure"><summary>How Covenant connects to ShipOS and the game</summary><p>Covenant is a private, captain-managed dispatch simulation. Generated requests and people are fictional local records, not actual network users or detected NPCs. Existing contacts, assignments, and voyage histories are retained. Bed capacity uses your ship’s telemetry and Quarters designations. Boarding and delivery require your confirmation; settlement changes the ShipOS ledger only. NPC deployment remains a separate, confirmed AiEnabled action. A profile’s qualifications do not grant in-game abilities.</p></details>
  </section>
}
