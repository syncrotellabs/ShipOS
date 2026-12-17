import type { CrewMember, PassengerFile } from './ShipOSPage'
import type { CovenantBed, CovenantPerson, CovenantState } from './covenant'
import { validateCovenantState } from './covenant.ts'
import { buildQuartersRows, type BedScan, type QuartersState } from './quarters.ts'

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
    const contract = contracts.find(item => item.status === 'aboard') || contracts.find(item => item.status === 'accepted') || contracts.at(-1)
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
        medical: existing?.medical || (contract.medicalBeds ? 'Covenant medical-transfer planning record; not in-game treatment.' : ''),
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

/** Saved quarters owners remain reserved, even if their profile has been removed. */
export function covenantBeds(worldId: string, state: CovenantState, scans: BedScan[], quarters: QuartersState, now = Date.now()): CovenantBed[] {
  if (!state.vessel || state.vessel.worldId !== worldId) return []
  return buildQuartersRows(worldId, scans, quarters).filter(row => row.shipId === state.vessel?.id).map(row => {
    const owner = row.assignment?.owner
    const person = owner && state.people.find(item => owner.kind === 'crew' ? item.crewId === owner.id : item.passengerId === owner.id)
    const age = now - Date.parse(row.scan?.scannedAt || '')
    return {
      id: row.bed.id, designation: row.assignment?.designation || '',
      ...(owner ? { ownerPersonId: person?.id || `reserved-${owner.kind}-${owner.id}` } : {}),
      functional: row.bed.functional,
      confirmed: row.availability === 'detected' && Number.isFinite(age) && age >= -5000 && age < 60000,
    }
  })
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
