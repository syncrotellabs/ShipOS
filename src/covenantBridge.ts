import type { CrewMember, PassengerFile } from './ShipOSPage'
import type { CovenantBed, CovenantContract, CovenantPerson, CovenantState } from './covenant'
import { allocateCovenantBeds, covenantPersonRelationships, validateCovenantState, COVENANT_LIMITS } from './covenant.ts'
import { buildQuartersRows, saveBedAssignment, type BedScan, type QuartersBedRow, type QuartersReservation, type QuartersState } from './quarters.ts'

function manuallyRegisteredAfter(person: CovenantPerson, contract: CovenantContract) {
  const registrationIndex = person.history.findLastIndex(event => event.kind === 'traveler')
  if (registrationIndex < 0) return false
  if (person.history[registrationIndex].contractId === contract.id) return true
  const closedIndex = person.history.findLastIndex(event => event.contractId === contract.id && ['completed', 'cancelled'].includes(event.kind))
  // Recorded event order is causal, including actions within one millisecond or
  // on consoles with different clocks. Older imports may only have timestamps.
  if (closedIndex >= 0) return registrationIndex > closedIndex
  return person.history[registrationIndex].at >= (contract.closedAt ?? contract.completedAt ?? contract.createdAt)
}

/** Stable links keep operational records attached to a single Covenant identity. */
export function bridgeCovenantRecords(state: CovenantState, crew: CrewMember[], passengers: PassengerFile[], previous?: CovenantState) {
  const people = state.people.map(person => ({ ...person,
    ...(person.employment === 'hired' && !person.crewId ? { crewId: `covenant-crew-${person.id}` } : {}),
    ...(state.contracts.some(contract => ['accepted', 'aboard', 'completed'].includes(contract.status) && contract.personIds.includes(person.id)) && !person.passengerId
      ? { passengerId: `covenant-passenger-${person.id}` } : {}),
  }))
  const nextCrew = [...crew], nextPassengers = [...passengers]
  for (const person of people) {
    const oldPerson = previous?.people.find(item => item.id === person.id)
    const profileChanged = JSON.stringify(oldPerson) !== JSON.stringify(person)
    if (person.crewId) {
      const index = nextCrew.findIndex(member => member.id === person.crewId)
      const existing = index >= 0 ? nextCrew[index] : undefined
      const wasHired = existing && (existing.employment ? existing.employment === 'hired' : !['Candidate', 'Applicant'].includes(existing.clearance))
      const sameEmployment = existing && wasHired === (person.employment === 'hired')
      const member: CrewMember = {
        ...existing, id: person.crewId, name: person.name, role: person.specialty,
        shift: existing?.shift || 'Unassigned', clearance: sameEmployment ? existing.clearance : person.employment === 'hired' ? 'Crew' : 'Candidate',
        employment: person.employment === 'hired' ? 'hired' : 'available',
        status: sameEmployment ? existing.status : person.employment === 'hired' ? 'Hired · Covenant contract' : 'Covenant contact',
        contractStatus: sameEmployment && oldPerson?.hireTerm === person.hireTerm ? existing.contractStatus : person.employment === 'hired' ? `${person.hireTerm === 'voyage' ? 'Per-voyage' : 'Ongoing'} contract` : 'Available contact',
        // Per-voyage rates are not recurring monthly payroll.
        rateMonthly: person.hireTerm === 'ongoing' ? person.rate : 0,
        credentials: person.qualifications, notes: person.biography, portraitId: person.portraitId,
        npcRole: person.npcRole || 'CREW', npcModel: person.npcModel || 'Default_Astronaut', suitColor: person.suitColor || '#75d69d',
      }
      // An imported profile may be a bounded view of a larger legacy file. Only
      // explicitly edited fields may replace their full original counterparts.
      if (existing && oldPerson) {
        if (person.name === oldPerson.name) member.name = existing.name
        if (person.specialty === oldPerson.specialty) member.role = existing.role
        if (person.biography === oldPerson.biography) member.notes = existing.notes
        if (JSON.stringify(person.qualifications) === JSON.stringify(oldPerson.qualifications)) member.credentials = existing.credentials
        if (person.portraitId === oldPerson.portraitId) member.portraitId = existing.portraitId
        if (person.rate === oldPerson.rate && person.hireTerm === oldPerson.hireTerm) member.rateMonthly = existing.rateMonthly
      }
      if (existing && profileChanged) nextCrew[index] = member
      else if (!existing) nextCrew.push(member)
    }
    if (!person.passengerId) continue
    const index = nextPassengers.findIndex(file => file.id === person.passengerId)
    const existing = index >= 0 ? nextPassengers[index] : undefined
    const contracts = state.contracts.filter(contract => contract.personIds.includes(person.id) && contract.status !== 'offered' && contract.status !== 'declined')
    const oldContracts = previous?.contracts.filter(contract => contract.personIds.includes(person.id) && contract.status !== 'offered' && contract.status !== 'declined')
    if (existing && !profileChanged && JSON.stringify(oldContracts) === JSON.stringify(contracts)) continue
    const currentContract = contracts.find(item => item.status === 'aboard') || contracts.find(item => item.status === 'accepted')
    const historicalContract = contracts.at(-1)
    const contract = currentContract || (historicalContract && !manuallyRegisteredAfter(person, historicalContract) ? historicalContract : undefined)
    if (!existing && !contract) continue
    const file: PassengerFile = {
      ...(existing || { id: person.passengerId, jobId: 'job-holding', manifestId: `COV-${person.id.slice(-8)}`, origin: '', destination: '', cabin: '', fare: 0, status: 'Prospect', clearance: 'Unverified', risk: 'Unassessed', baggageKg: 0, contact: '', medical: '', notes: '', createdAt: contract?.createdAt || Date.now() }),
      name: person.name, portraitId: person.portraitId, notes: person.biography,
      ...(contract ? {
        origin: contract.originName, destination: contract.destinationName,
        // Covenant settles the whole contract once; legacy passenger fares must not duplicate it.
        fare: 0,
        status: contract.status === 'aboard' ? 'Boarded' : contract.status === 'accepted' ? 'Booked' : contract.status === 'completed' ? 'Delivered' : 'Declined',
        cabin: contract.reservedBeds.find(item => item.personId === person.id)?.bedId || '',
        medical: existing?.medical || (contract.personIds.slice(0, contract.medicalBeds).includes(person.id) ? 'Covenant medical-transfer planning record; not in-game treatment.' : ''),
      } : {}),
    }
    if (existing && oldPerson) {
      if (person.name === oldPerson.name) file.name = existing.name
      if (person.biography === oldPerson.biography) file.notes = existing.notes
      if (person.portraitId === oldPerson.portraitId) file.portraitId = existing.portraitId
    }
    if (existing) nextPassengers[index] = file
    else nextPassengers.push(file)
  }
  return { state: { ...state, people }, crew: nextCrew, passengers: nextPassengers }
}

/** Explicitly enroll an existing identity for passage or care. This creates only
 * planning records: no booking, berth assignment, employment, money, or NPC action.
 */
export function recordCovenantTraveler(state: CovenantState, expectedPerson: CovenantPerson, kind: 'passenger' | 'patient', passengers: PassengerFile[], at = Date.now()) {
  if (!['passenger', 'patient'].includes(kind)) throw new Error('Choose passenger or patient registration.')
  const person = state.people.find(item => item.id === expectedPerson.id)
  if (!person || JSON.stringify(person) !== JSON.stringify(expectedPerson)) throw new Error('This contact changed. Reopen their profile before adding a travel or patient record.')
  if (!Number.isSafeInteger(at) || at < 0) throw new Error('A valid registration timestamp is required.')
  const passengerId = person.passengerId || `covenant-passenger-${person.id}`
  if (passengerId.length > 200) throw new Error('This contact identity is too long to link to a passenger file.')
  const existing = passengers.find(file => file.id === passengerId)
  if (!person.passengerId && existing) throw new Error('That passenger identity is already in use. Existing records have not been changed.')
  const activeBooking = state.contracts.some(contract => ['accepted', 'aboard'].includes(contract.status) && contract.personIds.includes(person.id))
  const readmission = Boolean(existing && ['Delivered', 'Declined'].includes(existing.status) && !activeBooking)
  if (person.passengerId && existing && !readmission && (kind === 'passenger' || covenantPersonRelationships(state, person, passengers).patient)) return { state, passengers }
  if (person.history.length >= COVENANT_LIMITS.history) throw new Error('This contact’s history is full. Existing records have not been changed.')
  const note = kind === 'patient' ? 'Patient registered in Covenant; care needs and medical berth assignment require captain review. No in-game treatment performed.' : ''
  const file: PassengerFile = {
    ...(existing || { id: passengerId, jobId: 'job-holding', manifestId: `COV-${person.id.slice(-8)}`, origin: '', destination: '', cabin: '', fare: 0, status: 'Prospect', clearance: 'Unverified', risk: 'Unassessed', baggageKg: 0, contact: '', medical: '', notes: person.biography, createdAt: at, name: person.name, ...(person.portraitId ? { portraitId: person.portraitId } : {}) }),
    ...(readmission ? { status: 'Prospect' as const } : {}),
    ...(kind === 'patient' ? { medical: existing?.medical?.trim() ? `${existing.medical}\n${note}` : note } : {}),
  }
  const previousJourney = readmission ? state.contracts.filter(contract => contract.personIds.includes(person.id) && ['completed', 'cancelled'].includes(contract.status)).at(-1) : undefined
  const event = { id: `traveler:${kind}:${person.id}:${at}`, at, kind: 'traveler', note: `Captain ${readmission ? 're-admitted' : 'registered'} this contact as a ${kind}. Historical voyages retained; no booking, berth, payment, or game action was created.`, ...(previousJourney ? { contractId: previousJourney.id } : {}) }
  const next: CovenantState = { ...state, people: state.people.map(item => item.id === person.id ? { ...item, passengerId, history: [...item.history, event] } : item) }
  const issues = validateCovenantState(next)
  if (issues.length) throw new Error(issues[0])
  return { state: next, passengers: existing ? passengers.map(item => item.id === passengerId ? file : item) : [...passengers, file] }
}

/** Saved quarters owners remain reserved, even if their profile has been removed. */
export function covenantBeds(worldId: string, state: CovenantState, scans: BedScan[], quarters: QuartersState, now = Date.now()): CovenantBed[] {
  if (!state.vessel || state.vessel.worldId !== worldId) return []
  return covenantRowBeds(state, buildQuartersRows(worldId, scans, quarters).filter(row => row.shipId === state.vessel?.id), now)
}

function covenantRowBeds(state: CovenantState, rows: QuartersBedRow[], now: number): CovenantBed[] {
  return rows.map(row => {
    const owner = row.assignment?.owner
    const person = owner && state.people.find(item => owner.kind === 'crew' ? item.crewId === owner.id : item.passengerId === owner.id)
    const age = now - Date.parse(row.scan?.scannedAt || '')
    return {
      id: row.bed.id, label: row.label, designation: row.assignment?.designation || '',
      ...(row.assignment?.passengerAvailable !== undefined ? { passengerAvailable: row.assignment.passengerAvailable } : {}),
      ...(owner ? { ownerPersonId: person?.id || `reserved-${owner.kind}-${owner.id}` } : {}),
      functional: row.bed.functional,
      confirmed: row.availability === 'detected' && Number.isFinite(age) && age >= -5000 && age < 60000,
    }
  })
}

export function covenantBedReservations(worldId: string, state: CovenantState): QuartersReservation[] {
  if (!state.vessel || state.vessel.worldId !== worldId) return []
  const shipId = state.vessel.id
  return state.contracts.flatMap(contract => {
    if (contract.status !== 'accepted' && contract.status !== 'aboard') return []
    const status = contract.status
    return contract.reservedBeds.map(reservation => {
      const person = state.people.find(item => item.id === reservation.personId)
      return { worldId, shipId, bedId: reservation.bedId, contractId: contract.id, personId: reservation.personId,
        ...(person?.passengerId ? { owner: { kind: 'passenger' as const, id: person.passengerId } } : {}),
        name: person?.name || 'Traveler', patient: contract.personIds.slice(0, contract.medicalBeds).includes(reservation.personId),
        status, route: `${contract.originName} → ${contract.destinationName}` }
    })
  })
}

/** Explicit captain action for registered travelers outside active bookings.
 * Booking berths stay route-scoped reservations, so delivery releases them.
 */
export function autoAssignCovenantTravelers(worldId: string, shipId: string, state: CovenantState, scans: BedScan[], quarters: QuartersState, passengers: PassengerFile[], now = Date.now()) {
  if (!worldId || (state.vessel && state.vessel.worldId !== worldId) || (state.portraitCatalog && state.portraitCatalog.worldId !== worldId)) throw new Error('Open the matching game world before assigning travelers.')
  const rows = buildQuartersRows(worldId, scans, quarters).filter(row => row.shipId === shipId)
  const active = state.contracts.filter(contract => ['accepted', 'aboard'].includes(contract.status))
  const occupiedPeople = new Set(active.flatMap(contract => contract.personIds))
  const unavailable = new Set(active.flatMap(contract => contract.reservedBeds.map(item => item.bedId)))
  const requests = state.people.flatMap(person => {
    const file = passengers.find(item => item.id === person.passengerId)
    if (!file || ['Delivered', 'Declined'].includes(file.status) || occupiedPeople.has(person.id)) return []
    if (quarters.assignments.some(item => item.worldId === worldId && item.owner && (item.owner.kind === 'crew' ? item.owner.id === person.crewId : item.owner.id === person.passengerId))) return []
    const patient = covenantPersonRelationships(state, person, passengers).patient
    if (person.employment === 'hired' && !patient) return []
    return [{ personId: person.id, designation: patient ? 'medical' as const : 'passenger' as const }]
  })
  const reservations = allocateCovenantBeds(requests, covenantRowBeds(state, rows, now), unavailable)
  let next = quarters
  const assigned = reservations.map(reservation => {
    const row = rows.find(item => item.bed.id === reservation.bedId)!
    const person = state.people.find(item => item.id === reservation.personId)!
    const { sectionId: _oldSection, ...saved } = row.assignment!
    next = saveBedAssignment(next, { ...saved, worldId, shipId, bed: row.bed,
      ...(row.sectionId ? { sectionId: row.sectionId } : {}), owner: { kind: 'passenger', id: person.passengerId! } }, false)
    return { ...reservation, name: person.name, label: row.label, overflow: row.assignment?.designation === 'crew' }
  })
  return { quarters: next, assigned, unplaced: requests.filter(request => !reservations.some(item => item.personId === request.personId)) }
}

export function crewProfileUpdate(person: CovenantPerson, member: CrewMember): CovenantPerson {
  return { ...person, name: member.name, specialty: member.role, qualifications: member.credentials || [], biography: member.notes || '',
    portraitId: member.portraitId, npcRole: member.npcRole, npcModel: member.npcModel, suitColor: member.suitColor,
    rate: person.hireTerm === 'ongoing' ? member.rateMonthly || 0 : person.rate,
    employment: member.employment === 'hired' || (!member.employment && !['Candidate', 'Applicant'].includes(member.clearance)) ? 'hired' : person.employment === 'unavailable' ? 'unavailable' : 'available' }
}

export function reconcileCrewEdit(state: CovenantState, previous: CrewMember[], next: CrewMember[]): CovenantState {
  const result = { ...state, people: state.people.map(person => {
    const member = next.find(item => item.id === person.crewId)
    return member && JSON.stringify(member) !== JSON.stringify(previous.find(item => item.id === person.crewId)) ? crewProfileUpdate(person, member) : person
  }) }
  const issues = validateCovenantState(result)
  if (issues.length) throw new Error(issues[0])
  return result
}
