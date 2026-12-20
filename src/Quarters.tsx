import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { localApi } from './localState'
import {
  addQuartersSection, assignBedsToSection, bedAssignmentSignature, bedKey, buildQuartersRows, buildQuartersShips,
  passengerBedAvailable, quartersPeople, removeQuartersSection, renameQuartersSection, reorderQuartersSection, withPassengerAvailability,
  saveBedAssignment, withCrewOverflowAvailability, QUARTERS_SECTION_LIMIT,
  type BedAssignment, type BedDesignation, type BedOwner, type BedScan, type QuartersBedRow,
  type QuartersPerson, type QuartersReservation, type QuartersSection, type QuartersState,
} from './quarters'
import './quarters.css'

type QuartersProps = {
  worldId: string
  readOnly: boolean
  hosted: boolean
  state: QuartersState
  setState: Dispatch<SetStateAction<QuartersState>>
  crew: { id: string; name: string; employment?: string; clearance: string }[]
  passengers: { id: string; name: string; status: string }[]
  openPerson?: (kind: 'crew' | 'passenger', id: string) => void
  focusOwner?: BedOwner
  preferredShipId?: string
  ownerAliases?: BedOwner[][]
  renderOwnerPortrait?: (owner: BedOwner) => ReactNode
  reservations?: QuartersReservation[]
  patientIds?: string[]
  onAutoAssign?: (shipId: string) => string
}

const ownerKey = (owner?: BedOwner) => owner ? `${owner.kind}:${owner.id}` : ''
const personFor = (people: QuartersPerson[], owner?: BedOwner) => people.find(person => ownerKey(person) === ownerKey(owner))
const designationNames: Record<BedDesignation, string> = { captain: 'Captain', crew: 'Crew', passenger: 'Passenger', medical: 'Medical' }

export function quartersDraftOwner(people: QuartersPerson[], assigned?: BedOwner, focused?: BedOwner): BedOwner | undefined {
  // Focusing a profile is navigation, never permission to replace an occupant.
  return assigned || (personFor(people, focused)?.eligible ? focused : undefined)
}

const ownerGroup = (owner: BedOwner, aliases: BedOwner[][] = []) => aliases.find(group => group.some(item => ownerKey(item) === ownerKey(owner))) || [owner]
export function quartersOwnerConflicts(state: QuartersState, worldId: string, owner: BedOwner, exceptBedId?: string, aliases: BedOwner[][] = []) {
  const keys = new Set(ownerGroup(owner, aliases).map(ownerKey))
  return state.assignments.filter(item => item.worldId === worldId && item.bed.id !== exceptBedId && item.owner && keys.has(ownerKey(item.owner)))
}
export function quartersOwnerChoices(people: QuartersPerson[], state: QuartersState, worldId: string, aliases: BedOwner[][] = []) {
  return people.filter(person => {
    const group = ownerGroup(person, aliases)
    const existing = state.assignments.find(item => item.worldId === worldId && item.owner && group.some(owner => ownerKey(owner) === ownerKey(item.owner)))?.owner
    const preferred = existing || group.find(owner => people.some(candidate => ownerKey(candidate) === ownerKey(owner) && candidate.eligible)) || group[0]
    return ownerKey(person) === ownerKey(preferred)
  })
}
export function saveCanonicalBedAssignment(state: QuartersState, assignment: BedAssignment, confirmedFrom: string | undefined, aliases: BedOwner[][] = []) {
  const previous = assignment.owner ? quartersOwnerConflicts(state, assignment.worldId, assignment.owner, assignment.bed.id, aliases) : []
  if (previous.length > 1) throw Error('This linked person already has multiple saved berths. Remove the extra owners explicitly before assigning another bed.')
  if (confirmedFrom !== previous[0]?.bed.id) throw Error('That person’s berth changed. Review and confirm the current assignment before moving them.')
  const keys = new Set(assignment.owner ? ownerGroup(assignment.owner, aliases).map(ownerKey) : [])
  const cleared = previous.length ? { ...state, assignments: state.assignments.map(item => {
    if (item.worldId !== assignment.worldId || item.bed.id === assignment.bed.id || !item.owner || !keys.has(ownerKey(item.owner))) return item
    const { owner: _owner, ...preserved } = item
    return preserved
  }) } : state
  return saveBedAssignment(cleared, assignment, false)
}

function scanAge(stamp?: string) {
  if (!stamp || !Number.isFinite(Date.parse(stamp))) return 'No saved scan'
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(stamp)) / 1000))
  if (seconds < 60) return `Scanned ${seconds}s ago`
  if (seconds < 3600) return `Last scan ${Math.floor(seconds / 60)}m ago`
  return `Last scan ${new Date(stamp).toLocaleString()}`
}

function BedCard(props: {
  row: QuartersBedRow; worldId: string; readOnly: boolean; sections: QuartersSection[]
  people: QuartersPerson[]; save: (assignment: BedAssignment, confirmedFrom: string | undefined, expectedSignature: string) => boolean
  ownerChoices: QuartersPerson[]
  findConflict: (owner: BedOwner) => BedAssignment | undefined
  selected: boolean; select: (selected: boolean) => void
  selectionLocked: boolean; hasSelection: boolean; reportEditing: Dispatch<SetStateAction<string[]>>
  openPerson?: QuartersProps['openPerson']
  renderOwnerPortrait?: QuartersProps['renderOwnerPortrait']
  focusOwner?: BedOwner
  reservations: QuartersReservation[]
  patientIds?: string[]
}) {
  const { row } = props
  const [editing, setEditing] = useState(false)
  const { reportEditing } = props
  useEffect(() => {
    if (!editing) return
    reportEditing(ids => [...new Set([...ids, row.bed.id])])
    return () => reportEditing(ids => ids.filter(id => id !== row.bed.id))
  }, [editing, row.bed.id, reportEditing])
  const [label, setLabel] = useState('')
  const [sectionId, setSectionId] = useState('')
  const [owner, setOwner] = useState('')
  const [designation, setDesignation] = useState<BedDesignation | ''>('')
  const [editBaseline, setEditBaseline] = useState('')
  const [editError, setEditError] = useState('')
  const [moveRequest, setMoveRequest] = useState<{ assignment: BedAssignment; previousBedId: string; previousBedLabel: string } | null>(null)
  const assigned = row.assignment?.owner
  const person = personFor(props.people, assigned)
  // Display the saved owner, never the focused contact or an unsaved editor choice.
  const ownerPortrait = assigned && person ? props.renderOwnerPortrait?.(assigned) : null
  const ownerInitials = person?.name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toLocaleUpperCase() || '?'
  const eligible = props.ownerChoices.filter(item => item.eligible)
  if (person?.eligible && !eligible.some(item => ownerKey(item) === ownerKey(person))) eligible.push(person)
  const unresolved = Boolean(assigned && (!person || !person.eligible))
  const formDisabled = props.readOnly || Boolean(moveRequest)
  return <article aria-label={`${row.label} bed`} className={`quartersBed${row.availability !== 'detected' ? ' quartersBedUnconfirmed' : ''}`}>
    <label className="quartersBedSelect"><input type="checkbox" aria-label={`Select ${row.label}`} checked={props.selected} disabled={props.readOnly || props.selectionLocked} onChange={event => props.select(event.target.checked)} />Select bed</label>
    <header><div><h4>{row.label}</h4><p>{row.bed.gridName || 'Ship grid'} · {row.bed.name || 'Unnamed bed'}</p></div><span className="quartersTag">{row.availability === 'detected' ? row.bed.functional ? 'Functional' : 'Not functional' : row.availability === 'not-seen' ? 'Not seen in last complete scan' : 'Presence unconfirmed'}</span></header>
    <p className="quartersNote">Designation: {row.assignment?.designation ? designationNames[row.assignment.designation] : 'Not designated'}</p>
    <div className="quartersPassengerAvailability">
      {row.assignment?.designation === 'medical' ? <><strong>Medical berth · patient work</strong><p className="quartersNote">Medical beds count automatically when unowned, functional, freshly scanned, and not reserved by another booking. No passenger checkbox is needed. Use Edit bed to change this berth’s purpose.</p></> : row.assignment?.designation === 'crew' ? <><label><input type="checkbox" aria-label={`Available for overflow: ${row.label}`} checked={!assigned && row.assignment.passengerAvailable !== false} disabled={props.readOnly || props.hasSelection || props.selectionLocked || Boolean(assigned)} onChange={event => {
        try {
          props.save(withCrewOverflowAvailability(row.assignment!, event.target.checked), undefined, bedAssignmentSignature(row.assignment))
          setEditError('')
        } catch (error) { setEditError((error as Error).message) }
      }} />Available for overflow</label><p className="quartersNote">Empty Crew bunks can take passengers or patients after designated beds. Existing owners are protected. Unchecking closes this bunk to new overflow; existing bookings stay reserved.</p></> : <><label><input type="checkbox" aria-label={`Available for passengers: ${row.label}`} checked={passengerBedAvailable(row.assignment)} disabled={props.readOnly || props.hasSelection || props.selectionLocked || Boolean(assigned)} onChange={event => {
        try {
          const { sectionId: _oldSection, ...saved } = row.assignment || { worldId: props.worldId, shipId: row.shipId, bed: row.bed, label: '' }
          const assignment = withPassengerAvailability({ ...saved, worldId: props.worldId, shipId: row.shipId, bed: row.bed, ...(row.sectionId ? { sectionId: row.sectionId } : {}) }, event.target.checked)
          props.save(assignment, undefined, bedAssignmentSignature(row.assignment))
          setEditError('')
        } catch (error) { setEditError((error as Error).message) }
      }} />Available for passengers</label>
      <p className="quartersNote">{assigned ? 'This bed has an owner. Clear the owner in Edit bed before offering it to passengers.' : 'Checking sets Passenger designation for ordinary fares, not patient work. For sickbay, choose Medical in Edit bed instead. Unchecking closes it to new fares; existing bookings stay reserved. A fresh scan and a functional bed are still required.'}</p></>}
      {!editing && editError && <p className="quartersWarning" role="alert">{editError}</p>}
    </div>
    {props.reservations.length > 0 && <div className="quartersReservations" aria-label="Booking reservations">{props.reservations.map(reservation => {
      const portrait = reservation.owner ? props.renderOwnerPortrait?.(reservation.owner) : null
      return <div key={`${reservation.contractId}:${reservation.personId}`} className="quartersBedOwner">
        <span className={`quartersOwnerPortrait${portrait ? '' : ' quartersOwnerPortraitPlaceholder'}`} role="img" aria-label={portrait ? `Portrait of ${reservation.name}` : `No portrait available for ${reservation.name}`}>{portrait || <span aria-hidden="true">{reservation.name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('')}</span>}</span>
        <div><strong>{reservation.name}</strong><p className="quartersNote">{reservation.patient ? 'Patient' : 'Passenger'} · {reservation.status === 'aboard' ? 'Confirmed aboard' : 'Reserved · awaiting pickup'}{row.assignment?.designation === 'crew' ? ' · Crew overflow' : ''}</p><p className="quartersNote">{reservation.route}</p>{reservation.owner && props.openPerson && <button type="button" onClick={() => props.openPerson?.(reservation.owner!.kind, reservation.owner!.id)}>Open traveler record</button>}</div>
      </div>
    })}<p className="quartersNote">Route reservations, not permanent owners. Released on delivery or cancellation.</p></div>}
    <div className="quartersBedOwner">
      {assigned && person && <span className={`quartersOwnerPortrait${ownerPortrait ? '' : ' quartersOwnerPortraitPlaceholder'}`} role="img" aria-label={ownerPortrait ? `Portrait of ${person.name}` : `No portrait available for ${person.name}`}>{ownerPortrait || <span aria-hidden="true">{ownerInitials}</span>}</span>}
      <p className={unresolved ? 'quartersWarning' : 'quartersOwner'}>{assigned ? `${assigned.kind === 'crew' ? 'Crew' : props.patientIds?.includes(assigned.id) ? 'Patient' : 'Passenger'} · ${person?.name || `Missing profile (${assigned.id})`}${person && !person.eligible ? ' · no longer eligible for a new berth' : ''}` : props.reservations.length ? 'No permanent owner · booking reserved' : 'No owner assigned'}</p>
    </div>
    {row.relocated && <p className="quartersWarning">This bed moved from another ship. Its owner is preserved; choose a section on this ship.</p>}
    {row.availability !== 'detected' && <p className="quartersNote">{row.availability === 'not-seen' ? 'It may have been removed or moved outside the scanned ship. Its saved label and owner are kept.' : 'The latest scan is missing or incomplete. Absence is not proof that this bed was removed.'}</p>}
    {!editing && <div className="quartersActions"><button type="button" disabled={props.readOnly || props.hasSelection} onClick={() => { setLabel(row.assignment?.label || ''); setSectionId(row.sectionId || ''); setOwner(ownerKey(quartersDraftOwner(props.people, assigned, props.focusOwner))); setDesignation(row.assignment?.designation || ''); setEditBaseline(bedAssignmentSignature(row.assignment)); setEditError(''); setMoveRequest(null); setEditing(true) }}>Edit bed</button>{person && props.openPerson && <button type="button" onClick={() => props.openPerson?.(person.kind, person.id)}>Open {person.kind === 'crew' ? 'crew' : 'passenger'} record</button>}</div>}
    {editing && <form className="quartersBedEditor" aria-label={`Edit ${row.label}`} onSubmit={event => {
      event.preventDefault()
      if (formDisabled) return
      if (editBaseline !== bedAssignmentSignature(row.assignment)) { setEditError('This bed assignment changed while you were editing. Cancel and reopen it to review the current owner and section before saving.'); return }
      const selected = props.people.find(item => ownerKey(item) === owner)
      if (owner && !selected && owner !== ownerKey(assigned)) { setEditError('The selected owner no longer exists. Choose another person or No owner before saving.'); return }
      const nextOwner = !owner ? undefined : selected ? { kind: selected.kind, id: selected.id } : assigned
      const assignment: BedAssignment = { worldId: props.worldId, shipId: row.shipId, bed: row.bed, label, ...(designation ? { designation } : {}), ...(row.assignment?.passengerAvailable !== undefined ? { passengerAvailable: row.assignment.passengerAvailable } : {}), ...(sectionId ? { sectionId } : {}), ...(nextOwner ? { owner: nextOwner } : {}) }
      const previous = nextOwner && props.findConflict(nextOwner)
      if (previous) { setMoveRequest({ assignment, previousBedId: previous.bed.id, previousBedLabel: previous.label || previous.bed.name }); return }
      if (props.save(assignment, undefined, editBaseline)) setEditing(false)
    }}>
      {editError && <p className="quartersWarning" role="alert">{editError}</p>}
      <label>Bed label<input value={label} placeholder={row.bed.name || 'Use detected name'} maxLength={120} disabled={formDisabled} onChange={event => setLabel(event.target.value)} /></label>
      <button className="quartersReset" type="button" disabled={formDisabled || !label} onClick={() => setLabel('')}>Use detected name</button>
      <label>Bed designation<select value={designation} disabled={formDisabled} onChange={event => setDesignation(event.target.value as BedDesignation | '')}><option value="">Not designated</option>{Object.entries(designationNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      <p className="quartersNote">Designation controls which work this bed supports; a section name does not change it. Unowned Medical beds count toward patient work automatically. Medical is a planning label, not a detected treatment capability.</p>
      <label>Section<select value={sectionId} disabled={formDisabled} onChange={event => setSectionId(event.target.value)}><option value="">Unassigned</option>{props.sections.map(section => <option key={section.id} value={section.id}>{section.label}</option>)}</select></label>
      <label>Owner<select value={owner} disabled={formDisabled} onChange={event => setOwner(event.target.value)}><option value="">No owner</option>{unresolved && <option value={ownerKey(assigned)}>{person?.name || assigned?.id} · existing assignment (unavailable)</option>}{(['crew', 'passenger'] as const).map(kind => <optgroup key={kind} label={kind === 'crew' ? 'Hired crew' : 'Passengers'}>{eligible.filter(item => item.kind === kind).map(item => <option key={ownerKey(item)} value={ownerKey(item)}>{item.name}</option>)}</optgroup>)}</select></label>
      {!eligible.length && <p className="quartersNote">Hire a contact or add a passenger in Mission control to assign an owner.</p>}
      {moveRequest ? <div className="quartersConfirmation" role="alert"><p>{personFor(props.people, moveRequest.assignment.owner)?.name || 'This person'} already owns {moveRequest.previousBedLabel}. Move their assignment to {moveRequest.assignment.label || moveRequest.assignment.bed.name}? The old bed will have no owner.</p><div className="quartersActions"><button type="button" disabled={props.readOnly} onClick={() => { if (props.save(moveRequest.assignment, moveRequest.previousBedId, editBaseline)) setEditing(false); setMoveRequest(null) }}>Confirm move</button><button type="button" onClick={() => setMoveRequest(null)}>Cancel move</button></div></div> : <div className="quartersActions"><button type="submit" disabled={props.readOnly}>Save bed</button><button type="button" onClick={() => setEditing(false)}>Cancel</button></div>}
    </form>}
    <details className="quartersBedDetails"><summary>Block details</summary><dl><div><dt>Block ID</dt><dd>{row.bed.id}</dd></div><div><dt>Definition</dt><dd>{row.bed.definitionId}</dd></div><div><dt>Grid ID</dt><dd>{row.bed.gridId}</dd></div><div><dt>Last scanned world XYZ (m)</dt><dd>{row.bed.x.toFixed(2)} / {row.bed.y.toFixed(2)} / {row.bed.z.toFixed(2)}</dd></div><div><dt>Last scanned integrity</dt><dd>{Math.round(row.bed.integrity * 100)}%</dd></div></dl></details>
  </article>
}

function SectionHeading(props: { section: QuartersSection; count: number; readOnly: boolean; first: boolean; last: boolean; rename: (label: string) => boolean; reorder: (direction: -1 | 1) => void; remove: () => void }) {
  const [editing, setEditing] = useState(false)
  const [confirmingRemoval, setConfirmingRemoval] = useState(false)
  const [label, setLabel] = useState(props.section.label)
  return <header className="quartersSectionHeading">
    {editing ? <form className="quartersInlineForm" onSubmit={event => { event.preventDefault(); if (!props.readOnly && props.rename(label)) setEditing(false) }}><label>Section label<input autoFocus required maxLength={80} value={label} disabled={props.readOnly} onChange={event => setLabel(event.target.value)} /></label><button type="submit" disabled={props.readOnly}>Save label</button><button type="button" onClick={() => setEditing(false)}>Cancel</button></form> : <h3>{props.section.label} <span>{props.count} {props.count === 1 ? 'bed' : 'beds'}</span></h3>}
    <div className="quartersActions"><button type="button" disabled={props.readOnly || editing || confirmingRemoval} onClick={() => { setLabel(props.section.label); setEditing(true) }}>Rename</button><button type="button" aria-label={`Move ${props.section.label} up`} disabled={props.readOnly || props.first || confirmingRemoval} onClick={() => props.reorder(-1)}>Move up</button><button type="button" aria-label={`Move ${props.section.label} down`} disabled={props.readOnly || props.last || confirmingRemoval} onClick={() => props.reorder(1)}>Move down</button><button type="button" disabled={props.readOnly || confirmingRemoval} onClick={() => { setEditing(false); setConfirmingRemoval(true) }}>Remove section</button></div>
    {confirmingRemoval && <div className="quartersConfirmation" role="alert"><p>Remove “{props.section.label}”? Its {props.count} {props.count === 1 ? 'bed moves' : 'beds move'} to Unassigned. Bed labels, designations, and owners will be kept.</p><div className="quartersActions"><button type="button" disabled={props.readOnly} onClick={() => { if (!props.readOnly) props.remove(); setConfirmingRemoval(false) }}>Confirm remove section</button><button type="button" onClick={() => setConfirmingRemoval(false)}>Cancel removal</button></div></div>}
  </header>
}

export function Quarters(props: QuartersProps) {
  const [catalog, setCatalog] = useState<{ worldId: string; scans: BedScan[] } | null>(null)
  const [loadError, setLoadError] = useState('')
  const [worldMismatch, setWorldMismatch] = useState(false)
  const [notice, setNotice] = useState('')
  const [selectedShip, setSelectedShip] = useState('')
  const [newSection, setNewSection] = useState('')
  const [selection, setSelection] = useState<{ scope: string; ids: string[] }>({ scope: '', ids: [] })
  const [targetSection, setTargetSection] = useState('')
  const [editingBeds, setEditingBeds] = useState<string[]>([])
  useEffect(() => {
    let cancelled = false, busy = false
    setCatalog(null); setLoadError(''); setWorldMismatch(false); setNotice(''); setSelectedShip(''); setNewSection('')
    const refresh = async () => {
      if (busy || !props.worldId) return
      busy = true
      try {
        const value = await localApi<{ worldId: string; scans: BedScan[] }>(`/api/quarters/beds?worldId=${encodeURIComponent(props.worldId)}`)
        if (!cancelled && value.worldId === props.worldId) { setCatalog(value); setLoadError(''); setWorldMismatch(false) }
      } catch (error) {
        if (!cancelled) {
          setLoadError((error as Error).message)
          if ((error as { status?: number }).status === 409) { setCatalog(null); setWorldMismatch(true) }
        }
      } finally { busy = false }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 5000)
    const resume = () => { if (document.visibilityState === 'visible') void refresh() }
    window.addEventListener('online', resume); document.addEventListener('visibilitychange', resume)
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener('online', resume); document.removeEventListener('visibilitychange', resume) }
  }, [props.worldId])
  const scans = catalog?.worldId === props.worldId ? catalog.scans : []
  const ships = buildQuartersShips(props.worldId, scans, props.state)
  const focusedAssignment = props.focusOwner && quartersOwnerConflicts(props.state, props.worldId, props.focusOwner, undefined, props.ownerAliases)[0]
  const preferredShip = focusedAssignment?.shipId || props.preferredShipId
  const ship = ships.find(item => item.id === selectedShip) || ships.find(item => item.id === preferredShip) || ships[0]
  useEffect(() => { setSelectedShip('') }, [props.focusOwner?.kind, props.focusOwner?.id, props.preferredShipId])
  const sections = props.state.sections.filter(item => item.worldId === props.worldId && item.shipId === ship?.id)
  const rows = buildQuartersRows(props.worldId, scans, props.state).filter(item => item.shipId === ship?.id)
  const people = quartersPeople(props.crew, props.passengers)
  const ownerChoices = quartersOwnerChoices(people, props.state, props.worldId, props.ownerAliases)
  const focusedChoice = props.focusOwner && ownerChoices.find(person => ownerGroup(props.focusOwner!, props.ownerAliases).some(owner => ownerKey(owner) === ownerKey(person)))
  const readOnly = props.readOnly || worldMismatch
  const selectionScope = `${props.worldId}:${ship?.id || ''}`
  const selectedIds = selection.scope === selectionScope ? selection.ids : []
  const selectionValid = selectedIds.every(id => rows.some(row => row.bed.id === id))
  const targetValid = !targetSection || sections.some(section => section.id === targetSection)
  useEffect(() => { setSelection({ scope: selectionScope, ids: [] }); setTargetSection('') }, [selectionScope])
  const selectBed = (id: string, selected: boolean) => setSelection(current => {
    const ids = current.scope === selectionScope ? current.ids : []
    return { scope: selectionScope, ids: selected ? [...new Set([...ids, id])] : ids.filter(value => value !== id) }
  })
  const edit = (transform: (state: QuartersState) => QuartersState, message: string) => {
    if (readOnly) return false
    try { props.setState(transform(props.state)); setNotice(message); return true } catch (error) { setNotice((error as Error).message); return false }
  }
  const save = (assignment: BedAssignment, confirmedFrom: string | undefined, expectedSignature: string) => {
    if (readOnly || assignment.worldId !== props.worldId) return false
    const existing = props.state.assignments.find(item => item.worldId === props.worldId && item.bed.id === assignment.bed.id)
    if (bedAssignmentSignature(existing) !== expectedSignature) { setNotice('This bed assignment changed. Cancel and reopen it before saving.'); return false }
    const latest = buildQuartersRows(props.worldId, scans, props.state).find(item => item.bed.id === assignment.bed.id)
    if (!latest || latest.shipId !== assignment.shipId) { setNotice('This bed moved or is no longer in the scanned catalog. Reopen its current entry before saving.'); return false }
    if (assignment.owner && !personFor(people, assignment.owner)?.eligible && ownerKey(existing?.owner) !== ownerKey(assignment.owner)) {
      setNotice('This person is no longer eligible for a new berth. Choose hired crew or a current passenger.')
      return false
    }
    if (assignment.owner && ownerKey(existing?.owner) !== ownerKey(assignment.owner) && props.reservations?.some(item => item.worldId === props.worldId && item.bedId === assignment.bed.id)) {
      setNotice('This bed is reserved by an active booking. Finish or cancel the booking before assigning a permanent owner.')
      return false
    }
    return edit(state => saveCanonicalBedAssignment(state, { ...assignment, bed: latest.bed }, confirmedFrom, props.ownerAliases), 'Bed assignment saved. No in-game blocks or NPCs were changed.')
  }
  const renderBeds = (sectionId?: string) => {
    const items = rows.filter(row => row.sectionId === sectionId)
    return items.length ? <div className="quartersBeds">{items.map(row => <BedCard key={bedKey(props.worldId, row.bed.id)} row={row} worldId={props.worldId} readOnly={readOnly} sections={sections} people={people} ownerChoices={ownerChoices} save={save} findConflict={owner => quartersOwnerConflicts(props.state, props.worldId, owner, row.bed.id, props.ownerAliases)[0]} selectionLocked={editingBeds.length > 0} hasSelection={selectedIds.length > 0} reportEditing={setEditingBeds} selected={selectedIds.includes(row.bed.id)} select={selected => selectBed(row.bed.id, selected)} openPerson={props.openPerson} renderOwnerPortrait={props.renderOwnerPortrait} focusOwner={focusedChoice} patientIds={props.patientIds} reservations={(props.reservations || []).filter(item => item.worldId === props.worldId && item.bedId === row.bed.id)} />)}</div> : <p className="quartersNote">{sectionId ? 'No beds in this section. Edit a detected bed to place it here.' : 'All known beds are in a section.'}</p>
  }
  return <section className="quartersPage" aria-label="Ship quarters">
    <header className="quartersPageHeading"><div><p className="quartersEyebrow">Ship accommodation</p><h2>Quarters</h2><p>Group detected beds into sections and assign a crew member or passenger to each berth.</p></div>{ship && <label>Ship<select value={ship.id} onChange={event => { setSelectedShip(event.target.value); setNotice(''); setNewSection('') }}>{ships.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}</header>
    <p className="quartersNote">Assignments are ShipOS records, not physical occupancy or NPC orders. Sections group beds; each bed’s designation controls Passenger or Medical work capacity.{props.hosted ? ' Bed scans arrive with the live broadcast; assignments synchronize when private mission sync is enabled.' : ''}{props.readOnly ? ' Read-only access: you can browse ships, sections, and block details.' : ''}</p>
    {loadError && <p className="quartersWarning" role="alert">Bed scan unavailable: {loadError}. Saved assignments are retained.</p>}
    {worldMismatch && <p className="quartersWarning">The active world changed. Reload ShipOS to edit that world’s separate quarters records.</p>}
    {notice && <p className="quartersNotice" role="status">{notice}</p>}
    {!ship && <div className="quartersEmpty"><h3>No ship beds scanned yet</h3><p>Update the ShipOS mod and take control of your ship’s cockpit to scan beds. The next broadcast will list detected beds here.</p><p>No example beds or crew are added automatically.</p></div>}
    {ship && <>
      <div className="quartersOverview"><span><b>{rows.filter(row => row.availability === 'detected').length}</b> detected beds</span><span><b>{sections.length}</b> sections</span><span><b>{rows.filter(row => row.assignment?.owner).length}</b> assigned owners</span><span><b>{rows.filter(row => row.availability !== 'detected').length}</b> unconfirmed beds</span><p title={ship.scan?.scannedAt}>{scanAge(ship.scan?.scannedAt)}{ship.scan && !ship.scan.complete ? ' · partial scan; missing beds are unconfirmed' : ship.scan ? ' · complete scan' : ''}</p></div>
      {props.onAutoAssign && <div className="quartersBulk"><button type="button" disabled={readOnly || editingBeds.length > 0 || selectedIds.length > 0} onClick={() => {
        if (readOnly || editingBeds.length || selectedIds.length) return
        try { setNotice(props.onAutoAssign!(ship.id)) } catch (error) { setNotice((error as Error).message) }
      }}>Auto-assign passengers &amp; patients</button><p className="quartersNote">Assign unberthed registered travelers on this ship: Medical beds for patients, Passenger beds for passengers, then spare Crew bunks. Patients get first choice of overflow. Existing owners, Captain’s quarters, and booking reservations are protected. Bookings assign their own route-scoped berths automatically when accepted.</p></div>}
      {ship.scan && Date.now() - Date.parse(ship.scan.scannedAt) > 30000 && <p className="quartersWarning">Showing the last known scan. Take control of this ship with the updated mod to refresh it.</p>}
      {!rows.length && <p className="quartersNote">{ship.scan?.complete ? 'No beds were detected on this ship. You can still plan sections below.' : 'No beds are available from this partial scan yet. Saved sections can still be managed below.'}</p>}
      <form className="quartersAddSection quartersInlineForm" onSubmit={event => { event.preventDefault(); if (edit(state => addQuartersSection(state, { id: `section-${crypto.randomUUID()}`, worldId: props.worldId, shipId: ship.id, label: newSection }), 'Section added.')) setNewSection('') }}><label>New section<input placeholder="e.g. Crew deck / Guest cabins" maxLength={80} required disabled={readOnly || props.state.sections.length >= QUARTERS_SECTION_LIMIT} value={newSection} onChange={event => setNewSection(event.target.value)} /></label><button type="submit" disabled={readOnly || !newSection.trim() || props.state.sections.length >= QUARTERS_SECTION_LIMIT}>Add section</button></form>
      {props.state.sections.length >= QUARTERS_SECTION_LIMIT && <p className="quartersWarning">Section limit reached ({QUARTERS_SECTION_LIMIT}). Remove an unused section to add another.</p>}
      {rows.length > 0 && <form className="quartersBulk" aria-label="Assign selected beds to section" onSubmit={event => {
        event.preventDefault()
        if (editingBeds.length || !selectionValid || !targetValid) return
        if (edit(state => assignBedsToSection(state, scans, props.worldId, ship.id, selectedIds, targetSection || undefined), `${selectedIds.length} beds moved to ${sections.find(section => section.id === targetSection)?.label || 'Unassigned'}. Labels, designations, and owners were preserved.`)) setSelection({ scope: selectionScope, ids: [] })
      }}><strong>{selectedIds.length} beds selected</strong><div className="quartersActions"><button type="button" disabled={readOnly || editingBeds.length > 0} onClick={() => setSelection({ scope: selectionScope, ids: rows.map(row => row.bed.id) })}>Select all beds</button><button type="button" disabled={!selectedIds.length} onClick={() => setSelection({ scope: selectionScope, ids: [] })}>Clear selection</button></div><label>Move selected beds to<select value={targetSection} disabled={readOnly} onChange={event => setTargetSection(event.target.value)}><option value="">Unassigned</option>{!targetValid && <option value={targetSection} disabled>Section removed — choose another</option>}{sections.map(section => <option key={section.id} value={section.id}>{section.label}</option>)}</select></label><button type="submit" disabled={readOnly || editingBeds.length > 0 || !selectedIds.length || !selectionValid || !targetValid}>Move selected beds</button><p className="quartersNote">Only the section changes. Owners, designations and labels stay with each bed. Missing saved beds can also be organized.</p>{editingBeds.length > 0 && <p className="quartersNote">Finish or cancel bed edits before selecting beds.</p>}{!selectionValid && <p role="alert" className="quartersWarning">A selected bed moved or disappeared. Clear or refresh your selection before moving beds.</p>}</form>}
      {sections.map((section, index) => <section key={`${props.worldId}:${section.id}`} className="quartersSection" aria-label={section.label}><SectionHeading section={section} count={rows.filter(row => row.sectionId === section.id).length} readOnly={readOnly || editingBeds.length > 0} first={index === 0} last={index === sections.length - 1} rename={label => edit(state => renameQuartersSection(state, props.worldId, section.id, label), 'Section renamed.')} reorder={direction => { edit(state => reorderQuartersSection(state, props.worldId, ship.id, section.id, direction), 'Section order updated.') }} remove={() => { edit(state => removeQuartersSection(state, props.worldId, ship.id, section.id), 'Section removed. Bed labels, designations, and owners were preserved.') }} />{renderBeds(section.id)}</section>)}
      <section className="quartersSection quartersUnassigned" aria-label="Unassigned beds"><header className="quartersSectionHeading"><h3>Unassigned <span>{rows.filter(row => !row.sectionId).length} beds</span></h3><p>No section selected</p></header>{renderBeds()}</section>
    </>}
  </section>
}
