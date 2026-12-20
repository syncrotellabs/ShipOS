/** Covenant records describe a captain-managed simulation, not real network users or game entities. */
export type CovenantService = 'passenger' | 'medical' | 'freight' | 'charter' | 'assistance' | 'specialist'
export type CovenantVessel = {
  id: string
  worldId: string
  name: string
  captain: string
  homePort: string
  services: CovenantService[]
  available: boolean
  cargoCapacityKg: number
}
export type CovenantStop = { id: string; name: string; x: number; y: number; z: number; contactId?: string; dwellMinutes: number }
/** A flexible planning preference, never a deadline or an automatic flight command. */
export type CovenantCruisePlan = { mode: 'open' | 'target' | 'range'; unit: 'hours' | 'days'; minMinutes?: number; maxMinutes?: number }
export type CovenantHistory = { id: string; at: number; kind: string; note: string; contractId?: string }
export type CovenantPerson = {
  id: string
  name: string
  source: 'generated' | 'imported' | 'authored'
  specialty: string
  qualifications: string[]
  biography: string
  locationStopId?: string
  rate: number
  employment: 'available' | 'hired' | 'unavailable'
  hireTerm: 'voyage' | 'ongoing'
  portraitId?: string
  /** Immutable catalog provenance; changing a displayed portrait never creates a second contact. */
  catalogId?: string
  catalogWorldId?: string
  crewId?: string
  passengerId?: string
  history: CovenantHistory[]
  npcRole?: 'CREW' | 'REPAIR' | 'COMBAT' | 'SCAVENGER'
  npcModel?: 'Default_Astronaut' | 'Default_Astronaut_Female'
  suitColor?: string
}
export type CovenantReservation = { bedId: string; personId: string }
export type CovenantContract = {
  id: string
  family: CovenantService
  templateId: string
  title: string
  description: string
  reason: string
  originStopId: string
  destinationStopId: string
  originName: string
  destinationName: string
  personIds: string[]
  clientId: string
  payout: number
  cargoKg: number
  medicalBeds: number
  requiredSpecialty?: string
  status: 'offered' | 'accepted' | 'aboard' | 'completed' | 'cancelled' | 'declined'
  createdAt: number
  acceptedAt?: number
  boardedAt?: number
  completedAt?: number
  closedAt?: number
  settledAt?: number
  reservedBeds: CovenantReservation[]
}
export type CovenantState = { version: 1; vessel: CovenantVessel | null; stops: CovenantStop[]; people: CovenantPerson[]; contracts: CovenantContract[]; boardCycle: number; cruisePlan?: CovenantCruisePlan; portraitCatalog?: { worldId: string; representedIds: string[] } }
/** Only confirmed functional beds on the registered ship should be passed in. */
export type CovenantBed = { id: string; label?: string; designation: 'captain' | 'crew' | 'passenger' | 'medical' | ''; passengerAvailable?: boolean; ownerPersonId?: string; functional: boolean; confirmed: boolean }
export type CovenantLegacyCrew = { id: string; name: string; role: string; clearance: string; employment?: string; credentials?: string[]; notes?: string; rateMonthly?: number; portraitId?: string; npcRole?: CovenantPerson['npcRole']; npcModel?: CovenantPerson['npcModel']; suitColor?: string }
export type CovenantLegacyPassenger = { id: string; name: string; status: string; notes?: string; portraitId?: string; medical?: string }
export type CovenantPortraitContact = { id: string; label: string; specialty: string; contactName?: string; contactBiography?: string; contactQualifications?: readonly string[] }
export type CovenantTemplate = { id: string; family: CovenantService; title: string; description: string; reason: string; passengers: number; medicalBeds: number; cargoKg: number; basePay: number; requiredSpecialty?: string }

export const COVENANT_LIMITS = { stops: 32, people: 2000, contracts: 2000, history: 200, cargoKg: 1_000_000_000, money: 1_000_000_000, durationMinutes: 525600 }

export function createCovenantState(): CovenantState { return { version: 1, vessel: null, stops: [], people: [], contracts: [], boardCycle: 0 } }

function cruisePlanIssues(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['Cruise duration must be a valid planning object.']
  const plan = value as Record<string, unknown>
  const issues: string[] = []
  if (Object.keys(plan).some(key => !['mode', 'unit', 'minMinutes', 'maxMinutes'].includes(key))) issues.push('Cruise duration contains an unsupported field.')
  if (!['open', 'target', 'range'].includes(plan.mode as string)) issues.push('Choose an open-ended, target, or flexible-range cruise duration.')
  if (!['hours', 'days'].includes(plan.unit as string)) issues.push('Choose hours or days for the cruise duration.')
  const duration = (minutes: unknown, label: string) => {
    if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 1 || minutes > COVENANT_LIMITS.durationMinutes) issues.push(`${label} must be between 1 minute and 365 days.`)
  }
  if (plan.mode === 'open') {
    if (plan.minMinutes !== undefined || plan.maxMinutes !== undefined) issues.push('An open-ended cruise cannot have duration bounds.')
  } else if (plan.mode === 'target') {
    duration(plan.minMinutes, 'Target cruise duration')
    if (plan.maxMinutes !== undefined) issues.push('A target cruise has one duration, not a maximum bound.')
  } else if (plan.mode === 'range') {
    duration(plan.minMinutes, 'Minimum cruise duration')
    duration(plan.maxMinutes, 'Maximum cruise duration')
    if (typeof plan.minMinutes === 'number' && typeof plan.maxMinutes === 'number' && plan.maxMinutes < plan.minMinutes) issues.push('Maximum cruise duration cannot be less than the minimum.')
  }
  return issues
}

function sameCruisePlan(first: CovenantCruisePlan | undefined, second: CovenantCruisePlan | undefined) {
  if (Object.is(first, second)) return true
  if (!first || !second || typeof first !== 'object' || typeof second !== 'object') return false
  const firstKeys = Object.keys(first), secondKeys = Object.keys(second)
  return firstKeys.length === secondKeys.length && firstKeys.every(key => Object.prototype.hasOwnProperty.call(second, key) && Object.is(first[key as keyof CovenantCruisePlan], second[key as keyof CovenantCruisePlan]))
}

/** Timing may change during a voyage without touching the route, bookings, or reserved beds. */
export function setCruisePlan(state: CovenantState, plan: CovenantCruisePlan, expectedPlan: CovenantCruisePlan | undefined): CovenantState {
  if (!sameCruisePlan(state.cruisePlan, expectedPlan)) throw new Error('The cruise duration changed while you were editing. Reload the latest duration and try again.')
  const issues = cruisePlanIssues(plan)
  if (issues.length) throw new Error(issues[0])
  const next = { ...state, cruisePlan: { ...plan } }
  const stateIssues = validateCovenantState(next)
  if (stateIssues.length) throw new Error(stateIssues[0])
  return sameCruisePlan(state.cruisePlan, plan) ? state : next
}

/** A stop's duration is independent of its position in the locked booked itinerary. */
export function setStopDuration(state: CovenantState, stopId: string, minutes: number, expectedMinutes: number): CovenantState {
  const stop = state.stops.find(item => item.id === stopId)
  if (!stop) throw new Error('This itinerary stop no longer exists. Reload the itinerary and try again.')
  if (!Object.is(stop.dwellMinutes, expectedMinutes)) throw new Error('This stop’s duration changed while you were editing. Reload the latest duration and try again.')
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0 || minutes > COVENANT_LIMITS.durationMinutes) throw new Error('Stop duration must be between 0 minutes and 365 days.')
  const next = { ...state, stops: state.stops.map(item => item.id === stopId ? { ...item, dwellMinutes: minutes } : item) }
  const issues = validateCovenantState(next)
  if (issues.length) throw new Error(issues[0])
  return Object.is(stop.dwellMinutes, minutes) ? state : next
}

export const COVENANT_TEMPLATES: CovenantTemplate[] = [
  { id: 'commuter', family: 'passenger', title: 'A seat on your next flight', description: 'A local traveler needs a berth on the next scheduled departure.', reason: 'A straightforward fare on a route you already intend to fly.', passengers: 1, medicalBeds: 0, cargoKg: 15, basePay: 1200 },
  { id: 'family', family: 'passenger', title: 'Family passage', description: 'Three relatives are relocating together and need individual passenger berths.', reason: 'Fill several berths without adding a stop.', passengers: 3, medicalBeds: 0, cargoKg: 100, basePay: 3600 },
  { id: 'workers', family: 'passenger', title: 'Shift-change shuttle', description: 'Two outpost workers need transport before their next rotation.', reason: 'A repeatable connection between working settlements.', passengers: 2, medicalBeds: 0, cargoKg: 40, basePay: 2500 },
  { id: 'patient-transfer', family: 'medical', title: 'Scheduled patient transfer', description: 'One patient needs a medical berth and a hired doctor for the journey.', reason: 'Put a staffed sickbay to useful work along your filed route.', passengers: 1, medicalBeds: 1, cargoKg: 30, basePay: 5500, requiredSpecialty: 'doctor' },
  { id: 'medevac', family: 'medical', title: 'Priority medical evacuation', description: 'Two patients require separate medical beds and a doctor. Coordinate departure manually; this does not simulate treatment.', reason: 'A higher-value medical assignment requiring verified medical capacity.', passengers: 2, medicalBeds: 2, cargoKg: 80, basePay: 11000, requiredSpecialty: 'doctor' },
  { id: 'medical-team', family: 'medical', title: 'Medical team rotation', description: 'Two visiting clinic staff need ordinary passenger accommodation.', reason: 'Support a remote clinic even when your sickbay is unavailable.', passengers: 2, medicalBeds: 0, cargoKg: 150, basePay: 3800 },
  { id: 'parcel', family: 'freight', title: 'Priority parcel run', description: 'A sealed shipment needs recorded delivery at your destination.', reason: 'Small freight that can share a passenger voyage.', passengers: 0, medicalBeds: 0, cargoKg: 25, basePay: 900 },
  { id: 'industrial', family: 'freight', title: 'Industrial resupply', description: 'A workshop is awaiting a pallet of replacement parts.', reason: 'Earn from otherwise unused declared cargo capacity.', passengers: 0, medicalBeds: 0, cargoKg: 1200, basePay: 4100 },
  { id: 'cold-chain', family: 'freight', title: 'Laboratory sample courier', description: 'A research group requests careful delivery of packaged samples. Handling is captain-confirmed, not game inventory tracking.', reason: 'A compact delivery with a useful research contact.', passengers: 0, medicalBeds: 0, cargoKg: 80, basePay: 2400 },
  { id: 'expedition', family: 'charter', title: 'Expedition party charter', description: 'Three researchers book group transport and equipment space; this is a shared-voyage group charter, not exclusive use of the vessel.', reason: 'Carry a group to a destination already on your itinerary.', passengers: 3, medicalBeds: 0, cargoKg: 450, basePay: 6800 },
  { id: 'delegation', family: 'charter', title: 'Delegation group booking', description: 'Two delegates need confirmed passenger berths on the same flight.', reason: 'Build a repeat-client relationship through a group charter.', passengers: 2, medicalBeds: 0, cargoKg: 100, basePay: 4900 },
  { id: 'stranded', family: 'assistance', title: 'Stranded crew passage', description: 'Two crew members whose original transport fell through need a lift.', reason: 'Your scheduled stop can reconnect a stranded crew.', passengers: 2, medicalBeds: 0, cargoKg: 50, basePay: 2800 },
  { id: 'relief', family: 'assistance', title: 'Outpost relief supplies', description: 'Deliver a recorded relief consignment to an outpost on your route.', reason: 'Turn a normal voyage into practical outpost support.', passengers: 0, medicalBeds: 0, cargoKg: 600, basePay: 3000 },
  { id: 'technician', family: 'specialist', title: 'Technician and tools', description: 'A repair specialist needs passage with a toolkit to an off-site assignment.', reason: 'A passenger and small freight booking combined.', passengers: 1, medicalBeds: 0, cargoKg: 200, basePay: 3200 },
  { id: 'salvage-team', family: 'specialist', title: 'Salvage team transfer', description: 'Two salvage contractors need transport and equipment space. Salvage itself remains a separate captain-managed activity.', reason: 'Make a useful connection with specialists working near your route.', passengers: 2, medicalBeds: 0, cargoKg: 500, basePay: 4700 },
]

function hash(text: string) {
  let value = 2166136261
  for (let index = 0; index < text.length; index++) { value ^= text.charCodeAt(index); value = Math.imul(value, 16777619) }
  return value >>> 0
}
function checkTime(now: number) { if (!Number.isSafeInteger(now) || now < 0) throw new Error('Use a valid non-negative timestamp.') }
function active(contract: CovenantContract) { return contract.status === 'accepted' || contract.status === 'aboard' }
function range(state: CovenantState, contract: CovenantContract): [number, number] { return [state.stops.findIndex(stop => stop.id === contract.originStopId), state.stops.findIndex(stop => stop.id === contract.destinationStopId)] }
function overlaps(state: CovenantState, first: CovenantContract, second: CovenantContract) {
  const [a, b] = range(state, first), [c, d] = range(state, second)
  return a >= 0 && c >= 0 && a < d && c < b
}
function history(person: CovenantPerson, event: CovenantHistory): CovenantPerson {
  if (person.history.some(previous => previous.id === event.id)) return person
  if (person.history.length >= COVENANT_LIMITS.history) throw new Error('This contact’s history is full. Export records before adding more activity.')
  return { ...person, history: [...person.history, event] }
}
export function canEditItinerary(state: CovenantState) { return !state.contracts.some(active) }

/** Import by immutable legacy ID, never by display name. Existing Covenant edits and history win. */
export function reconcilePeople(state: CovenantState, crew: CovenantLegacyCrew[], passengers: CovenantLegacyPassenger[]): CovenantState {
  const people = [...state.people]
  // Old forms allowed longer free text. This is a bounded display copy only:
  // full source material stays untouched in the legacy personnel/passenger file.
  const viewText = (value: string | undefined, limit: number, fallback = '') => (value || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, limit) || fallback
  const safeLink = (value: string | undefined) => Boolean(value && value.length <= 200 && value.trim() && !/[\u0000-\u001f\u007f]/.test(value))
  const nextId = (kind: string, id: string) => {
    const base = `${kind}:${id}`
    const bounded = base.length <= 200 ? base : `${kind}:${hash(id).toString(36)}:${id.slice(0, 170)}`
    if (!people.some(person => person.id === bounded)) return bounded
    let suffix = 1
    while (people.some(person => person.id === `${bounded.slice(0, 185)}:${suffix}`)) suffix++
    return `${bounded.slice(0, 185)}:${suffix}`
  }
  for (const person of crew) if (people.length < COVENANT_LIMITS.people && safeLink(person.id) && !people.some(existing => existing.crewId === person.id)) {
    people.push({ id: nextId('crew', person.id), name: viewText(person.name, 120, 'Unnamed crew contact'), source: 'imported', specialty: viewText(person.role, 120, 'Crew'), qualifications: [...new Set((person.credentials || []).map(item => viewText(item, 120)).filter(Boolean))].slice(0, 32), biography: viewText(person.notes, 4000, 'Imported from the existing ship personnel record.'), rate: Math.max(0, Math.min(COVENANT_LIMITS.money, Number.isFinite(person.rateMonthly) ? person.rateMonthly! : 0)), employment: (person.employment ? person.employment === 'hired' : !['Applicant', 'Candidate'].includes(person.clearance)) ? 'hired' : 'available', hireTerm: 'ongoing', crewId: person.id, history: [], ...(safeLink(person.portraitId) ? { portraitId: person.portraitId } : {}), ...(person.npcRole ? { npcRole: person.npcRole } : {}), ...(person.npcModel ? { npcModel: person.npcModel } : {}), ...(person.suitColor && /^#[a-fA-F0-9]{6}$/.test(person.suitColor) ? { suitColor: person.suitColor } : {}) })
  }
  for (const person of passengers) if (people.length < COVENANT_LIMITS.people && safeLink(person.id) && !people.some(existing => existing.passengerId === person.id)) {
    people.push({ id: nextId('passenger', person.id), name: viewText(person.name, 120, 'Unnamed passenger contact'), source: 'imported', specialty: 'Traveler', qualifications: [], biography: viewText(person.notes, 4000, 'Imported from the existing passenger manifest.'), rate: 0, employment: 'unavailable', hireTerm: 'voyage', passengerId: person.id, history: [], ...(safeLink(person.portraitId) ? { portraitId: person.portraitId } : {}) })
  }
  return people.length === state.people.length ? state : { ...state, people }
}

/** Materialize the bundled portrait gallery as independent, editable NPC contacts.
 * Call after legacy import, then explicitly persist the returned state. All initial
 * fields are deterministic so two consoles initialize the same world identically.
 * Existing identities, edited portraits, employment, and history are never reset.
 */
export function reconcilePortraitContacts(state: CovenantState, worldId: string, entries: readonly CovenantPortraitContact[]): CovenantState {
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(worldId) || ['unassigned-world', 'hosted-world'].includes(worldId) || (state.vessel && state.vessel.worldId !== worldId) || (state.portraitCatalog && state.portraitCatalog.worldId !== worldId)) return state
  const people = [...state.people]
  const representedIds = [...(state.portraitCatalog?.representedIds || [])]
  for (const entry of entries) {
    if (!/^portrait-[a-z0-9-]{1,50}$/.test(entry.id) || !entry.label.trim() || entry.label.length > 120 || !entry.specialty.trim() || entry.specialty.length > 120 || /[\u0000-\u001f\u007f]/.test(entry.label + entry.specialty) || representedIds.includes(entry.id)) continue
    const validMetadataText = (value: unknown, limit: number) => typeof value === 'string' && Boolean(value.trim()) && value.length <= limit && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
    if ((entry.contactName !== undefined && !validMetadataText(entry.contactName, 120))
      || (entry.contactBiography !== undefined && !validMetadataText(entry.contactBiography, 4000))
      || (entry.contactQualifications !== undefined && (!Array.isArray(entry.contactQualifications) || entry.contactQualifications.length > 32 || entry.contactQualifications.some(item => !validMetadataText(item, 120))))) continue
    if (representedIds.length >= COVENANT_LIMITS.people) break
    // A face already selected for one or several saved contacts is represented.
    // Keep all identities and original source types untouched; do not guess which
    // person a shared image belongs to. This receipt also survives portrait edits.
    if (people.some(person => person.portraitId === entry.id || (person.catalogId === entry.id && person.catalogWorldId === worldId))) { representedIds.push(entry.id); continue }
    if (people.length >= COVENANT_LIMITS.people) continue
    // Full world provenance remains above. Bounded IDs also fit the game bridge's
    // 100-character, alphanumeric/hyphen crew identifiers after its prefix.
    const id = `catalog-${hash(worldId).toString(36)}-${hash(`covenant:${worldId}`).toString(36)}-${entry.id}`
    // A deliberate authored ID collision is preserved, not replaced or silently renamed.
    if (people.some(person => person.id === id)) continue
    const qualifications = [...new Set([
      ...(/\b(doctor|surgeon)\b/i.test(entry.label) ? ['Medical doctor'] : []),
      ...(/\bpilot\b/i.test(`${entry.label} ${entry.specialty}`) ? ['Pilot'] : []),
      ...(/\bengineer(?:ing)?\b/i.test(`${entry.label} ${entry.specialty}`) ? ['Engineer'] : []),
      ...(entry.contactQualifications || []).map(item => item.trim()),
    ])]
    if (qualifications.length > 32) continue
    people.push({
      id, name: entry.contactName?.trim() || entry.label, source: 'generated', specialty: entry.specialty,
      qualifications,
      biography: entry.contactBiography?.trim() || `${entry.label} is a Covenant NPC contact specializing in ${entry.specialty.toLowerCase()}. This editable profile comes from the ShipOS portrait catalog, not a connected player or a spawned game character. Record personal details and negotiate hiring terms before engagement.`,
      rate: 0, employment: 'available', hireTerm: 'voyage', portraitId: entry.id,
      catalogId: entry.id, catalogWorldId: worldId, history: [], npcRole: 'CREW',
    })
    representedIds.push(entry.id)
  }
  return people.length === state.people.length && representedIds.length === (state.portraitCatalog?.representedIds.length || 0) ? state : { ...state, people, portraitCatalog: { worldId, representedIds } }
}

/** Relationship badges are derived from existing links, never competing profile copies. */
export function covenantPersonRelationships(state: CovenantState, person: CovenantPerson, passengers: readonly CovenantLegacyPassenger[] = []) {
  const contracts = state.contracts.filter(contract => contract.personIds.includes(person.id))
  const medical = passengers.find(file => file.id === person.passengerId)?.medical?.trim() || ''
  const clearMedicalNote = /^(?:none(?: reported)?|n\/?a|not applicable|no(?: known)? medical (?:issues|needs|conditions)(?: reported)?|clear|fit for travel)[.!]?$/i.test(medical)
  return {
    crew: person.employment === 'hired',
    passenger: Boolean(person.passengerId) || contracts.length > 0,
    patient: person.specialty.trim().toLowerCase() === 'patient' || Boolean(medical && !clearMedicalNote) || contracts.some(contract => !['cancelled', 'declined'].includes(contract.status) && contract.personIds.slice(0, contract.medicalBeds).includes(person.id)),
    client: state.contracts.some(contract => contract.clientId === person.id),
    catalog: Boolean(person.catalogId && person.catalogWorldId),
  }
}

const FIRST_NAMES = ['Ada', 'Mika', 'Ivo', 'Nia', 'Tomas', 'Rhea', 'Oren', 'Juno', 'Sana', 'Felix', 'Mara', 'Dax', 'Vera', 'Eli', 'Tali', 'Cato']
const LAST_NAMES = ['Voss', 'Kepler', 'Morrow', 'Sato', 'Vale', 'Mercer', 'Park', 'Sol', 'Calder', 'Navarro', 'Rook', 'Ibarra', 'Ash', 'Reed', 'Chen', 'Aster']
function generatedPerson(id: string, stop: CovenantStop, specialty = 'Traveler'): CovenantPerson {
  const seed = hash(id)
  return { id, name: `${FIRST_NAMES[seed % FIRST_NAMES.length]} ${LAST_NAMES[(seed >>> 8) % LAST_NAMES.length]}`, source: 'generated', specialty, qualifications: specialty === 'Doctor' ? ['Medical doctor', 'Passenger care'] : specialty === 'Engineer' ? ['Mechanical maintenance'] : specialty === 'Pilot' ? ['Recorded flight qualification'] : [], biography: `A generated Covenant ${specialty.toLowerCase()} profile based at ${stop.name}. This is a simulation contact, not a connected player or a spawned game character.`, locationStopId: stop.id, rate: specialty === 'Doctor' ? 1600 : specialty === 'Pilot' ? 1200 : specialty === 'Engineer' ? 1000 : 0, employment: specialty === 'Traveler' ? 'unavailable' : 'available', hireTerm: 'voyage', history: [], npcRole: specialty === 'Engineer' ? 'REPAIR' : 'CREW', npcModel: seed % 2 ? 'Default_Astronaut' : 'Default_Astronaut_Female', suitColor: ['#4fb3d2', '#d9a858', '#77b49a', '#c18ad5'][seed % 4] }
}

/** Explicit refresh only. Old offers close, accepted work and every existing contact remain intact. */
export function generateBoard(state: CovenantState, now = Date.now()): CovenantState {
  checkTime(now)
  const issues = validateCovenantState(state)
  if (issues.length) throw new Error(issues[0])
  if (!state.vessel) throw new Error('Register a vessel before requesting work.')
  if (!state.vessel.available) throw new Error('Go available for work before refreshing the board.')
  if (state.stops.length < 2) throw new Error('File at least two itinerary stops before requesting work.')
  if (!state.vessel.services.length) throw new Error('Select at least one offered service.')
  const cycle = state.boardCycle + 1
  if (!Number.isSafeInteger(cycle)) throw new Error('The board cycle limit has been reached.')
  const seed = `${state.vessel.id}:${state.vessel.worldId}:${state.stops.map(stop => `${stop.id}:${stop.x}:${stop.y}:${stop.z}`).join('|')}:${cycle}`
  const people = [...state.people]
  const contracts = state.contracts.map(contract => contract.status === 'offered' ? { ...contract, status: 'declined' as const, closedAt: now } : contract)
  const allocatedPeople = new Set(contracts.filter(active).flatMap(contract => [...contract.personIds, contract.clientId]))
  const templates = COVENANT_TEMPLATES.filter(template => state.vessel!.services.includes(template.family))
  templates.forEach((template, index) => {
    const start = index % (state.stops.length - 1)
    const end = start + 1 + (hash(`${seed}:${template.id}`) % (state.stops.length - start - 1))
    const origin = state.stops[start], destination = state.stops[end]
    const id = `cv-${hash(`${seed}:${template.id}`).toString(36)}-${cycle}-${template.id}`
    const party = Array.from({ length: Math.max(1, template.passengers) }, (_, partyIndex) => {
      // These are requests on a simulated board, never automatic bookings. Prefer
      // known travelers; other explicitly located contacts may also request passage.
      // Hired crew and already-booked people are never volunteered.
      const candidates = people.filter(person => person.employment !== 'hired' && person.locationStopId === origin.id && !allocatedPeople.has(person.id))
      const returning = candidates.find(person => person.specialty === 'Traveler') || candidates.find(person => person.source !== 'generated')
      const selected = returning || generatedPerson(`${id}-person-${partyIndex}`, origin)
      if (!returning) people.push(selected)
      allocatedPeople.add(selected.id)
      return selected
    })
    let distance = 0
    for (let leg = start; leg < end; leg++) distance += Math.hypot(state.stops[leg + 1].x - state.stops[leg].x, state.stops[leg + 1].y - state.stops[leg].y, state.stops[leg + 1].z - state.stops[leg].z)
    contracts.push({ id, family: template.family, templateId: template.id, title: template.title, description: template.description, reason: `${template.reason} Pickup at ${origin.name}; drop-off at ${destination.name}.`, originStopId: origin.id, destinationStopId: destination.id, originName: origin.name, destinationName: destination.name, personIds: party.slice(0, template.passengers).map(person => person.id), clientId: party[0].id, payout: Math.min(COVENANT_LIMITS.money, Math.round(template.basePay + distance / 1000 * 2)), cargoKg: template.cargoKg, medicalBeds: template.medicalBeds, ...(template.requiredSpecialty ? { requiredSpecialty: template.requiredSpecialty } : {}), status: 'offered', createdAt: now, reservedBeds: [] })
  })
  for (const specialty of ['Doctor', 'Pilot', 'Engineer']) {
    // A persistent local hiring pool, not a new set of candidates on every refresh.
    const id = `cv-specialist-${hash(`${state.vessel.worldId}:${state.vessel.id}:${state.stops[0].id}:${specialty}`).toString(36)}`
    if (!people.some(person => person.id === id)) people.push(generatedPerson(id, state.stops[0], specialty))
  }
  if (people.length > COVENANT_LIMITS.people || contracts.length > COVENANT_LIMITS.contracts) throw new Error('The dispatch record limit has been reached. Export records before starting a new campaign.')
  return { ...state, people, contracts, boardCycle: cycle }
}

export function personQualifies(person: CovenantPerson, specialty: string) {
  const requested = specialty.trim().toLowerCase()
  const credentials = [person.specialty, ...person.qualifications].map(value => value.trim().toLowerCase())
  return credentials.some(value => value === requested || (requested === 'doctor' && ['medical doctor', 'physician'].includes(value)))
}

/** Crew bunks are a shared overflow pool, never two independent capacities. */
export function berthSupports(bed: CovenantBed, designation: 'passenger' | 'medical', existingReservation = false) {
  return (bed.designation === designation || bed.designation === 'crew')
    && (existingReservation || bed.designation === 'medical' || bed.passengerAvailable !== false)
}

export function allocateCovenantBeds(requests: { personId: string; designation: 'passenger' | 'medical' }[], beds: CovenantBed[], unavailable: ReadonlySet<string> = new Set()): CovenantReservation[] {
  const used = new Set(unavailable), reservations: CovenantReservation[] = []
  // Patients get first choice of the shared overflow after designated sickbay.
  const ordered = [...requests].sort((a, b) => Number(b.designation === 'medical') - Number(a.designation === 'medical') || a.personId.localeCompare(b.personId))
  for (const request of ordered) {
    if (reservations.some(item => item.personId === request.personId)) continue
    const owned = beds.filter(bed => bed.ownerPersonId === request.personId)
    const eligible = (owned.length ? owned : beds).filter(bed => bed.confirmed && bed.functional && !used.has(bed.id)
      && (!bed.ownerPersonId || bed.ownerPersonId === request.personId) && berthSupports(bed, request.designation))
      .sort((a, b) => Number(a.designation === 'crew') - Number(b.designation === 'crew') || a.id.localeCompare(b.id))
    const bed = eligible[0]
    if (bed) { used.add(bed.id); reservations.push({ bedId: bed.id, personId: request.personId }) }
  }
  return requests.flatMap(request => reservations.filter(item => item.personId === request.personId)).filter((item, index, all) => all.findIndex(other => other.personId === item.personId) === index)
}

function reservationsFor(state: CovenantState, contract: CovenantContract, beds: CovenantBed[]): CovenantReservation[] {
  const competing = state.contracts.filter(other => other.id !== contract.id && active(other) && overlaps(state, contract, other))
  const unavailable = new Set(competing.flatMap(other => other.reservedBeds.map(reservation => reservation.bedId)))
  return allocateCovenantBeds(contract.personIds.map((personId, index) => ({ personId, designation: index < contract.medicalBeds ? 'medical' : 'passenger' })), beds, unavailable)
}

function berthBlockers(state: CovenantState, contract: CovenantContract, beds: CovenantBed[], designation: 'passenger' | 'medical') {
  if (!beds.length) return `No bed records match registered flagship “${state.vessel?.name || 'Ship'}”. Check its telemetry ship ID in Flagship & services and take control of that ship to scan its beds.`
  const appropriate = beds.filter(bed => bed.designation === designation || bed.designation === 'crew')
  if (!appropriate.length) return designation === 'passenger' ? 'In Quarters & care, check Available for passengers on unowned beds, or designate spare beds Crew for overflow on this flagship.' : 'In Quarters & care, designate unowned beds Medical, or Crew for overflow on this flagship.'
  const competing = state.contracts.filter(other => other.id !== contract.id && active(other) && overlaps(state, contract, other))
  const reserved = new Set(competing.flatMap(other => other.reservedBeds.map(item => item.bedId)))
  const counts = { closed: 0, unconfirmed: 0, damaged: 0, owned: 0, reserved: 0 }
  for (const bed of appropriate) {
    if (bed.designation !== 'medical' && bed.passengerAvailable === false) counts.closed++
    else if (!bed.confirmed) counts.unconfirmed++
    else if (!bed.functional) counts.damaged++
    else if (bed.ownerPersonId && !contract.personIds.includes(bed.ownerPersonId)) counts.owned++
    else if (reserved.has(bed.id)) counts.reserved++
  }
  return [
    counts.closed ? `${counts.closed} closed to new fares or overflow: check Available for passengers or Available for overflow in Quarters & care.` : '',
    counts.unconfirmed ? `${counts.unconfirmed} stale or unconfirmed: take control of the registered ship and wait for a fresh bed scan (under 60 seconds old).` : '',
    counts.damaged ? `${counts.damaged} not functional: repair these beds in game.` : '',
    counts.owned ? `${counts.owned} assigned to someone else: existing owners stay reserved.` : '',
    counts.reserved ? `${counts.reserved} already reserved by overlapping bookings.` : '',
  ].filter(Boolean).join(' ')
}

export function bookingIssues(state: CovenantState, contract: CovenantContract, beds: CovenantBed[]): string[] {
  const issues: string[] = []
  const vessel = state.vessel
  if (!vessel) return ['Register a vessel first.']
  if (!vessel.available) issues.push('The vessel is not currently available for work.')
  if (!vessel.services.includes(contract.family)) issues.push('Enable this service in your vessel registration.')
  const [start, end] = range(state, contract)
  if (start < 0 || end <= start) issues.push('Pickup and drop-off must follow the current itinerary order.')
  if (contract.status !== 'offered') issues.push('Only an open offer can be accepted.')
  if (contract.medicalBeds > contract.personIds.length) issues.push('Each medical bed must have an individual passenger profile.')
  const hired = new Set(state.people.filter(person => person.employment === 'hired').map(person => person.id))
  if (contract.personIds.some(id => !state.people.some(person => person.id === id))) issues.push('A passenger profile is missing.')
  if (contract.personIds.some(id => hired.has(id))) issues.push('Hired crew cannot also occupy a passenger booking on the same voyage.')
  if (contract.requiredSpecialty && !state.people.some(person => person.employment === 'hired' && personQualifies(person, contract.requiredSpecialty!))) issues.push(`Hire a qualified ${contract.requiredSpecialty} before accepting this assignment.${contract.requiredSpecialty.trim().toLowerCase() === 'doctor' ? ' In People & hiring, choose a Doctor-qualified contact. Their specialty or a recorded qualification must be Doctor, Medical doctor, or Physician; medical support alone does not meet this requirement.' : ''}`)
  const competing = state.contracts.filter(other => other.id !== contract.id && active(other) && overlaps(state, contract, other))
  if (competing.some(other => other.personIds.some(id => contract.personIds.includes(id)))) issues.push('A passenger already has an overlapping booking.')
  const selected = reservationsFor(state, contract, beds)
  const medicalSelected = selected.filter(item => contract.personIds.slice(0, contract.medicalBeds).includes(item.personId)).length
  const ordinarySelected = selected.length - medicalSelected
  if (medicalSelected < contract.medicalBeds) issues.push(`Needs ${contract.medicalBeds} available, confirmed, functional Medical bed${contract.medicalBeds === 1 ? '' : 's'} on every booked leg; available now: ${medicalSelected}. ${berthBlockers(state, contract, beds, 'medical')}`.trim())
  if (ordinarySelected < contract.personIds.length - contract.medicalBeds) issues.push(`Needs ${contract.personIds.length - contract.medicalBeds} available, confirmed, functional Passenger bed${contract.personIds.length - contract.medicalBeds === 1 ? '' : 's'} on every booked leg; available now: ${ordinarySelected}. ${berthBlockers(state, contract, beds, 'passenger')}`.trim())
  for (let leg = start; leg >= 0 && leg < end; leg++) {
    const reservedKg = competing.filter(other => { const [from, to] = range(state, other); return from <= leg && leg < to }).reduce((total, other) => total + other.cargoKg, 0)
    if (reservedKg + contract.cargoKg > vessel.cargoCapacityKg) { issues.push(`Declared cargo capacity is exceeded between ${state.stops[leg].name} and ${state.stops[leg + 1].name}.`); break }
  }
  return issues
}

export function acceptContract(state: CovenantState, id: string, beds: CovenantBed[], now = Date.now()): CovenantState {
  checkTime(now)
  const contract = state.contracts.find(item => item.id === id)
  if (!contract) throw new Error('This offer no longer exists.')
  if (contract.status === 'accepted' || contract.status === 'aboard' || contract.status === 'completed') return state
  const issues = bookingIssues(state, contract, beds)
  if (issues.length) throw new Error(issues[0])
  const accepted: CovenantContract = { ...contract, status: 'accepted', acceptedAt: now, reservedBeds: reservationsFor(state, contract, beds) }
  const participants = new Set([...contract.personIds, contract.clientId])
  return { ...state, contracts: state.contracts.map(item => item.id === id ? accepted : item), people: state.people.map(person => participants.has(person.id) ? history(person, { id: `${id}:accepted`, at: now, kind: 'booking', note: `Booked ${contract.title}: ${contract.originName} → ${contract.destinationName}.`, contractId: id }) : person) }
}

/** Captain confirmations only: does not credit a ledger, move cargo, spawn NPCs, or infer arrival. */
export function transitionContract(state: CovenantState, id: string, status: 'aboard' | 'completed' | 'cancelled' | 'declined', now = Date.now()): CovenantState {
  checkTime(now)
  const contract = state.contracts.find(item => item.id === id)
  if (!contract) throw new Error('This dispatch record no longer exists.')
  if (contract.status === status) return state
  const allowed = (status === 'aboard' && contract.status === 'accepted') || (status === 'completed' && contract.status === 'aboard') || (status === 'cancelled' && active(contract)) || (status === 'declined' && contract.status === 'offered')
  if (!allowed) throw new Error(`Cannot change a ${contract.status} booking to ${status}.`)
  const next: CovenantContract = { ...contract, status, ...(status === 'aboard' ? { boardedAt: now } : status === 'completed' ? { completedAt: now, closedAt: now } : { closedAt: now }) }
  const participants = new Set([...contract.personIds, contract.clientId])
  return { ...state, contracts: state.contracts.map(item => item.id === id ? next : item), people: state.people.map(person => participants.has(person.id) ? history({ ...person, ...(status === 'completed' && contract.personIds.includes(person.id) ? { locationStopId: contract.destinationStopId } : {}) }, { id: `${id}:${status}`, at: now, kind: status, note: `${contract.title}: ${status === 'aboard' ? 'captain confirmed boarding / loading' : status === 'completed' ? `captain confirmed delivery at ${contract.destinationName}` : status}.`, contractId: id }) : person) }
}

export type CovenantLeg = { from: CovenantStop; to: CovenantStop; distanceMeters: number; passengers: number; medicalBeds: number; cargoKg: number; passengerCapacity: number; medicalCapacity: number; crewOverflowCapacity: number; passengerOverflow: number; medicalOverflow: number; cargoCapacityKg: number }
export function routeLegs(state: CovenantState, beds: CovenantBed[]): CovenantLeg[] {
  return state.stops.slice(0, -1).map((from, index) => {
    const to = state.stops[index + 1]
    const bookings = state.contracts.filter(contract => { const [start, end] = range(state, contract); return active(contract) && start <= index && index < end })
    const passengers = new Set(bookings.flatMap(contract => contract.personIds))
    const reservedBeds = new Set(bookings.flatMap(contract => contract.reservedBeds.map(item => item.bedId)))
    const available = beds.filter(bed => bed.confirmed && bed.functional && (!bed.ownerPersonId || passengers.has(bed.ownerPersonId)))
    const overflow = bookings.flatMap(contract => contract.reservedBeds.filter(item => beds.some(bed => bed.id === item.bedId && bed.designation === 'crew')).map(item => ({ medical: contract.personIds.indexOf(item.personId) < contract.medicalBeds })))
    return { from, to, distanceMeters: Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z), passengers: bookings.reduce((sum, item) => sum + item.personIds.length - item.medicalBeds, 0), medicalBeds: bookings.reduce((sum, item) => sum + item.medicalBeds, 0), cargoKg: bookings.reduce((sum, item) => sum + item.cargoKg, 0), passengerCapacity: available.filter(bed => bed.designation === 'passenger' && (bed.passengerAvailable !== false || reservedBeds.has(bed.id))).length, medicalCapacity: available.filter(bed => bed.designation === 'medical').length, crewOverflowCapacity: available.filter(bed => bed.designation === 'crew' && (bed.passengerAvailable !== false || reservedBeds.has(bed.id))).length, passengerOverflow: overflow.filter(item => !item.medical).length, medicalOverflow: overflow.filter(item => item.medical).length, cargoCapacityKg: state.vessel?.cargoCapacityKg || 0 }
  })
}

/** Semantic validation complements the generated shape schema on both servers. */
export function validateCovenantState(state: CovenantState): string[] {
  const issues: string[] = []
  const text = (value: unknown, limit: number, label: string, empty = false) => { if (typeof value !== 'string' || value.length > limit || (!empty && !value.trim()) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) issues.push(`${label} must contain ${empty ? '0' : '1'}–${limit} valid characters.`) }
  const number = (value: unknown, min: number, max: number, label: string, integer = false) => { if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value))) issues.push(`${label} is outside the supported range.`) }
  const unique = (values: string[], label: string) => { if (new Set(values).size !== values.length) issues.push(`${label} must have unique IDs.`) }
  if (!state || state.version !== 1 || !Array.isArray(state.stops) || !Array.isArray(state.people) || !Array.isArray(state.contracts)) return ['Invalid Covenant state structure.']
  if (state.cruisePlan !== undefined) issues.push(...cruisePlanIssues(state.cruisePlan))
  if (state.portraitCatalog !== undefined) {
    const catalog = state.portraitCatalog
    if (!catalog || typeof catalog.worldId !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(catalog.worldId) || ['unassigned-world', 'hosted-world'].includes(catalog.worldId) || !Array.isArray(catalog.representedIds) || catalog.representedIds.length > COVENANT_LIMITS.people || catalog.representedIds.some(id => typeof id !== 'string' || !/^portrait-[a-z0-9-]{1,50}$/.test(id))) issues.push('The portrait catalog receipt requires a stable world and valid portrait IDs.')
    else unique(catalog.representedIds, 'Represented catalog portraits')
  }
  number(state.boardCycle, 0, Number.MAX_SAFE_INTEGER - 1, 'Board cycle', true)
  if (state.stops.length > COVENANT_LIMITS.stops || state.people.length > COVENANT_LIMITS.people || state.contracts.length > COVENANT_LIMITS.contracts) issues.push('Covenant record limit exceeded.')
  unique(state.stops.map(item => item.id), 'Itinerary stops'); unique(state.people.map(item => item.id), 'People'); unique(state.contracts.map(item => item.id), 'Contracts')
  if (state.vessel) {
    text(state.vessel.id, 200, 'Vessel ID'); text(state.vessel.worldId, 200, 'World ID'); text(state.vessel.name, 120, 'Vessel name'); text(state.vessel.captain, 120, 'Captain name'); text(state.vessel.homePort, 120, 'Home port', true)
    number(state.vessel.cargoCapacityKg, 0, COVENANT_LIMITS.cargoKg, 'Cargo capacity')
    if (!Array.isArray(state.vessel.services) || state.vessel.services.some(item => !['passenger', 'medical', 'freight', 'charter', 'assistance', 'specialist'].includes(item)) || new Set(state.vessel.services).size !== state.vessel.services.length) issues.push('Choose unique supported vessel services.')
    if (typeof state.vessel.available !== 'boolean') issues.push('Vessel availability must be enabled or disabled.')
  }
  for (const stop of state.stops) {
    text(stop.id, 200, 'Stop ID'); text(stop.name, 120, 'Stop name'); if (stop.contactId !== undefined) text(stop.contactId, 200, 'Map contact ID')
    for (const coordinate of [stop.x, stop.y, stop.z]) number(coordinate, -1e12, 1e12, 'Stop coordinate')
    number(stop.dwellMinutes, 0, COVENANT_LIMITS.durationMinutes, 'Stop dwell time')
  }
  const peopleIds = new Set(state.people.map(person => person.id)), stopIds = new Set(state.stops.map(stop => stop.id)), contractIds = new Set(state.contracts.map(contract => contract.id))
  const crewIds = state.people.flatMap(person => person.crewId ? [person.crewId] : []), passengerIds = state.people.flatMap(person => person.passengerId ? [person.passengerId] : [])
  unique(crewIds, 'Linked crew records'); unique(passengerIds, 'Linked passenger records')
  unique(state.people.flatMap(person => person.catalogId && person.catalogWorldId ? [`${person.catalogWorldId}:${person.catalogId}`] : []), 'Catalog contacts')
  for (const person of state.people) {
    text(person.id, 200, 'Person ID'); text(person.name, 120, 'Person name'); text(person.specialty, 120, 'Specialty', true); text(person.biography, 4000, 'Biography', true)
    number(person.rate, 0, COVENANT_LIMITS.money, 'Hiring rate')
    if (!['generated', 'imported', 'authored'].includes(person.source) || !['available', 'hired', 'unavailable'].includes(person.employment) || !['voyage', 'ongoing'].includes(person.hireTerm)) issues.push('Invalid profile source, employment, or contract term.')
    if (!Array.isArray(person.qualifications) || person.qualifications.length > 32) issues.push('A profile supports at most 32 qualifications.')
    else person.qualifications.forEach(item => text(item, 120, 'Qualification'))
    for (const value of [person.crewId, person.passengerId, person.portraitId, person.locationStopId]) if (value !== undefined) text(value, 200, 'Profile link')
    if (person.catalogId !== undefined || person.catalogWorldId !== undefined) {
      if (typeof person.catalogId !== 'string' || !/^portrait-[a-z0-9-]{1,50}$/.test(person.catalogId) || typeof person.catalogWorldId !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(person.catalogWorldId) || ['unassigned-world', 'hosted-world'].includes(person.catalogWorldId)) issues.push('Catalog contacts require a stable portrait and world identity.')
    }
    if (person.suitColor !== undefined && !/^#[a-fA-F0-9]{6}$/.test(person.suitColor)) issues.push('Suit colors must be six-digit hex colors.')
    if (!Array.isArray(person.history) || person.history.length > COVENANT_LIMITS.history) issues.push('Contact history limit exceeded.')
    else {
      unique(person.history.map(item => item.id), 'History events')
      for (const event of person.history) { text(event.id, 240, 'History ID'); text(event.kind, 60, 'History kind'); text(event.note, 1000, 'History note'); number(event.at, 0, Number.MAX_SAFE_INTEGER, 'History timestamp', true); if (event.contractId && !contractIds.has(event.contractId)) issues.push('A contact history references a missing contract.') }
    }
  }
  for (const contract of state.contracts) {
    text(contract.id, 200, 'Contract ID'); text(contract.templateId, 120, 'Template ID'); text(contract.title, 160, 'Contract title'); text(contract.description, 4000, 'Contract description'); text(contract.reason, 2000, 'Contract benefit'); text(contract.originStopId, 200, 'Pickup ID'); text(contract.destinationStopId, 200, 'Drop-off ID'); text(contract.originName, 120, 'Pickup name'); text(contract.destinationName, 120, 'Drop-off name')
    if (!['passenger', 'medical', 'freight', 'charter', 'assistance', 'specialist'].includes(contract.family) || !['offered', 'accepted', 'aboard', 'completed', 'cancelled', 'declined'].includes(contract.status)) issues.push('Unsupported contract family or status.')
    number(contract.payout, 0, COVENANT_LIMITS.money, 'Payout'); number(contract.cargoKg, 0, COVENANT_LIMITS.cargoKg, 'Shipment mass'); number(contract.medicalBeds, 0, 100, 'Medical beds', true)
    for (const value of [contract.createdAt, contract.acceptedAt, contract.boardedAt, contract.completedAt, contract.closedAt, contract.settledAt]) if (value !== undefined) number(value, 0, Number.MAX_SAFE_INTEGER, 'Contract timestamp', true)
    if (contract.requiredSpecialty !== undefined) text(contract.requiredSpecialty, 120, 'Required specialty')
    if (!Array.isArray(contract.personIds) || contract.personIds.length > 100 || contract.personIds.some(id => !peopleIds.has(id)) || new Set(contract.personIds).size !== contract.personIds.length) issues.push('Contract passengers must reference individual existing profiles.')
    if (!peopleIds.has(contract.clientId)) issues.push('A contract client profile is missing.')
    if (contract.medicalBeds > contract.personIds.length) issues.push('Medical capacity cannot exceed the individual passenger count.')
    // Closed work keeps its historical stop IDs when a new itinerary is filed.
    if (active(contract)) {
      const [start, end] = range(state, contract)
      if (!state.vessel || !stopIds.has(contract.originStopId) || !stopIds.has(contract.destinationStopId) || start >= end) issues.push('Active bookings require a registered vessel and their original ordered itinerary stops.')
      if (contract.reservedBeds.length !== contract.personIds.length) issues.push('Each booked passenger requires a reserved bed.')
      if (contract.personIds.some(id => state.people.some(person => person.id === id && person.employment === 'hired'))) issues.push('Hired crew cannot also hold an active passenger booking.')
      if (contract.requiredSpecialty && !state.people.some(person => person.employment === 'hired' && personQualifies(person, contract.requiredSpecialty!))) issues.push(`An active booking still requires a hired ${contract.requiredSpecialty}.`)
    }
    if (contract.settledAt !== undefined && contract.status !== 'completed') issues.push('Only completed work can be marked paid.')
    if (!Array.isArray(contract.reservedBeds) || contract.reservedBeds.length > 100) issues.push('Invalid berth reservation list.')
    else {
      unique(contract.reservedBeds.map(item => item.bedId), 'Reserved beds'); unique(contract.reservedBeds.map(item => item.personId), 'Reserved passengers')
      for (const reservation of contract.reservedBeds) { text(reservation.bedId, 200, 'Reserved bed ID'); if (!contract.personIds.includes(reservation.personId)) issues.push('A reserved bed must belong to a passenger on that booking.') }
    }
  }
  const bookings = state.contracts.filter(active)
  for (let first = 0; first < bookings.length; first++) for (let second = first + 1; second < bookings.length; second++) if (overlaps(state, bookings[first], bookings[second])) {
    if (bookings[first].personIds.some(id => bookings[second].personIds.includes(id))) issues.push('A passenger cannot hold overlapping active bookings.')
    if (bookings[first].reservedBeds.some(bed => bookings[second].reservedBeds.some(other => other.bedId === bed.bedId))) issues.push('A bed cannot be reserved by overlapping active bookings.')
  }
  for (let leg = 0; leg < state.stops.length - 1; leg++) {
    const cargo = bookings.filter(contract => { const [start, end] = range(state, contract); return start <= leg && leg < end }).reduce((sum, contract) => sum + contract.cargoKg, 0)
    if (cargo > (state.vessel?.cargoCapacityKg || 0)) { issues.push('Active bookings exceed the declared cargo capacity on a voyage leg.'); break }
  }
  return [...new Set(issues)]
}
