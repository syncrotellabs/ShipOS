export type DetectedBed = {
  id: string
  gridId: string
  gridName: string
  name: string
  definitionId: string
  x: number
  y: number
  z: number
  functional: boolean
  integrity: number
}

export type BedScan = {
  version: 1
  shipId: string
  shipName: string
  scannedAt: string
  complete: boolean
  beds: DetectedBed[]
}

export type QuartersSection = { id: string; worldId: string; shipId: string; label: string }
export type BedOwner = { kind: 'crew' | 'passenger'; id: string }
export type BedDesignation = 'captain' | 'crew' | 'passenger' | 'medical'
export type BedAssignment = {
  worldId: string
  shipId: string
  bed: DetectedBed
  label: string
  designation?: BedDesignation
  passengerAvailable?: boolean
  sectionId?: string
  owner?: BedOwner
}
export type QuartersRetiredShip = { worldId: string; shipId: string; replacedByShipId: string }
export type QuartersState = { sections: QuartersSection[]; assignments: BedAssignment[]; retiredShips?: QuartersRetiredShip[] }
export type QuartersPerson = { kind: 'crew' | 'passenger'; id: string; name: string; eligible: boolean }
export type QuartersShip = { id: string; name: string; scan?: BedScan }
export type QuartersBedRow = {
  bed: DetectedBed
  shipId: string
  scan?: BedScan
  assignment?: BedAssignment
  sectionId?: string
  label: string
  availability: 'detected' | 'not-seen' | 'unconfirmed'
  relocated: boolean
}

export const QUARTERS_SECTION_LIMIT = 128
export const QUARTERS_ASSIGNMENT_LIMIT = 2048

function cleanLabel(value: string, limit: number, allowEmpty = false) {
  const label = value.trim()
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new Error('Labels cannot contain control characters.')
  if ((!label && !allowEmpty) || label.length > limit) throw new Error(allowEmpty ? `Enter at most ${limit} characters for the label.` : `Enter 1–${limit} characters for the label.`)
  return label
}

/** A stable block identity, not its editable name or its current parent ship. */
export function bedKey(worldId: string, bedId: string) { return `${worldId}:${bedId}` }

/** Ignore refreshed scan details; detect edits to the saved assignment itself. */
export function bedAssignmentSignature(assignment?: BedAssignment) {
  return JSON.stringify(assignment ? [assignment.worldId, assignment.shipId, assignment.bed.id, assignment.label, assignment.designation || '', assignment.sectionId || '', assignment.owner?.kind || '', assignment.owner?.id || '', assignment.passengerAvailable ?? null] : null)
}

/** Legacy unowned Passenger beds stay open until explicitly closed. */
export function passengerBedAvailable(assignment?: BedAssignment) {
  return assignment?.designation === 'passenger' && assignment.passengerAvailable !== false && !assignment.owner
}

/** Offering a berth never removes an occupant or silently repurposes sickbay. */
export function withPassengerAvailability(assignment: BedAssignment, available: boolean): BedAssignment {
  if (typeof available !== 'boolean') throw new Error('Passenger availability must be checked or unchecked.')
  if (available && assignment.owner) throw new Error('This bed has an owner. Explicitly clear its owner in Edit bed before offering it to passengers.')
  if (available && assignment.designation === 'medical') throw new Error('Medical beds count toward patient work automatically. To repurpose this bed for ordinary passengers, explicitly change its designation in Edit bed.')
  return { ...assignment, ...(available ? { designation: 'passenger' as const } : {}), passengerAvailable: available }
}

/** Open a spare crew bunk without changing its purpose or displacing its owner. */
export function withCrewOverflowAvailability(assignment: BedAssignment, available: boolean): BedAssignment {
  if (typeof available !== 'boolean' || assignment.designation !== 'crew') throw new Error('Choose a Crew bed and check or uncheck overflow availability.')
  if (available && assignment.owner) throw new Error('This Crew bed already has an owner. Clear the owner explicitly before opening it for overflow.')
  return { ...assignment, passengerAvailable: available }
}

/** Derived booking display, not a permanent owner or proof of physical occupancy. */
export type QuartersReservation = {
  worldId: string; shipId: string; bedId: string; contractId: string; personId: string
  owner?: BedOwner; name: string; patient: boolean; status: 'accepted' | 'aboard'; route: string
}

function latestScans(scans: BedScan[]) {
  const latest = new Map<string, BedScan>()
  for (const scan of scans) {
    const previous = latest.get(scan.shipId)
    if (!previous || Date.parse(scan.scannedAt) > Date.parse(previous.scannedAt)) latest.set(scan.shipId, scan)
  }
  return [...latest.values()]
}

function currentScans(worldId: string, scans: BedScan[], state: QuartersState) {
  const retired = new Set((state.retiredShips || []).filter(item => item.worldId === worldId).map(item => item.shipId))
  return latestScans(scans.filter(scan => !retired.has(scan.shipId)))
}

export function buildQuartersShips(worldId: string, scans: BedScan[], state: QuartersState): QuartersShip[] {
  const ships = new Map<string, QuartersShip>()
  for (const scan of currentScans(worldId, scans, state)) ships.set(scan.shipId, { id: scan.shipId, name: scan.shipName || scan.shipId, scan })
  for (const assignment of state.assignments.filter(item => item.worldId === worldId)) {
    if (!ships.has(assignment.shipId)) ships.set(assignment.shipId, { id: assignment.shipId, name: assignment.bed.gridName || assignment.shipId })
  }
  for (const section of state.sections.filter(item => item.worldId === worldId)) {
    if (!ships.has(section.shipId)) ships.set(section.shipId, { id: section.shipId, name: section.shipId })
  }
  return [...ships.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** Telemetry is a view: never write snapshots into mission state on a polling tick. */
export function buildQuartersRows(worldId: string, scans: BedScan[], state: QuartersState): QuartersBedRow[] {
  const byShip = new Map(currentScans(worldId, scans, state).map(scan => [scan.shipId, scan]))
  const observed = new Map<string, { bed: DetectedBed; scan: BedScan }>()
  for (const scan of byShip.values()) for (const bed of scan.beds) {
    const previous = observed.get(bed.id)
    if (!previous || Date.parse(scan.scannedAt) > Date.parse(previous.scan.scannedAt)) observed.set(bed.id, { bed, scan })
  }
  const assignments = new Map(state.assignments.filter(item => item.worldId === worldId).map(item => [item.bed.id, item]))
  const ids = new Set([...observed.keys(), ...assignments.keys()])
  return [...ids].map(id => {
    const found = observed.get(id), assignment = assignments.get(id)
    const bed = found?.bed || assignment!.bed
    const shipId = found?.scan.shipId || assignment!.shipId
    const scan = found?.scan || byShip.get(shipId)
    const sectionId = state.sections.some(section => section.worldId === worldId && section.shipId === shipId && section.id === assignment?.sectionId) ? assignment?.sectionId : undefined
    return {
      bed, shipId, scan, assignment, sectionId, label: assignment?.label || bed.name || 'Unnamed bed',
      availability: found ? 'detected' as const : scan?.complete ? 'not-seen' as const : 'unconfirmed' as const,
      relocated: Boolean(assignment && assignment.shipId !== shipId),
    }
  }).sort((a, b) => a.label.localeCompare(b.label) || a.bed.id.localeCompare(b.bed.id))
}

export function addQuartersSection(state: QuartersState, section: QuartersSection): QuartersState {
  if (state.sections.length >= QUARTERS_SECTION_LIMIT) throw new Error(`The section limit is ${QUARTERS_SECTION_LIMIT}. Remove an unused section first.`)
  if (state.sections.some(item => item.id === section.id)) throw new Error('This section already exists.')
  return { ...state, sections: [...state.sections, { ...section, label: cleanLabel(section.label, 80) }] }
}

export function renameQuartersSection(state: QuartersState, worldId: string, sectionId: string, label: string): QuartersState {
  const next = cleanLabel(label, 80)
  return { ...state, sections: state.sections.map(item => item.worldId === worldId && item.id === sectionId ? { ...item, label: next } : item) }
}

export function reorderQuartersSection(state: QuartersState, worldId: string, shipId: string, sectionId: string, direction: -1 | 1): QuartersState {
  const indices = state.sections.flatMap((item, index) => item.worldId === worldId && item.shipId === shipId ? [index] : [])
  const position = indices.findIndex(index => state.sections[index].id === sectionId)
  if (position < 0 || position + direction < 0 || position + direction >= indices.length) return state
  const sections = [...state.sections], from = indices[position], to = indices[position + direction]
  ;[sections[from], sections[to]] = [sections[to], sections[from]]
  return { ...state, sections }
}

export function removeQuartersSection(state: QuartersState, worldId: string, shipId: string, sectionId: string): QuartersState {
  return {
    ...state,
    sections: state.sections.filter(item => !(item.worldId === worldId && item.shipId === shipId && item.id === sectionId)),
    assignments: state.assignments.map(item => {
      if (item.worldId !== worldId || item.shipId !== shipId || item.sectionId !== sectionId) return item
      const { sectionId: _removed, ...preserved } = item
      return preserved
    }),
  }
}

export function findOwnerBed(state: QuartersState, worldId: string, owner: BedOwner, exceptBedId?: string) {
  return state.assignments.find(item => item.worldId === worldId && item.bed.id !== exceptBedId && item.owner?.kind === owner.kind && item.owner.id === owner.id)
}

/** One immutable batch: resolve current rows and preserve all non-section annotations. */
export function assignBedsToSection(state: QuartersState, scans: BedScan[], worldId: string, shipId: string, bedIds: string[], sectionId?: string): QuartersState {
  const ids = new Set(bedIds)
  if (!ids.size) throw new Error('Select at least one bed.')
  if (sectionId && !state.sections.some(section => section.worldId === worldId && section.shipId === shipId && section.id === sectionId)) throw new Error('Choose a section on this ship, or Unassigned.')
  const currentRows = new Map(buildQuartersRows(worldId, scans, state).map(row => [row.bed.id, row]))
  const updates = new Map<string, BedAssignment>()
  for (const id of ids) {
    const row = currentRows.get(id)
    if (!row || row.shipId !== shipId) throw new Error('A selected bed moved or is no longer available on this ship. Review your selection.')
    const { sectionId: _previous, ...preserved } = row.assignment || { worldId, shipId, bed: row.bed, label: '' }
    updates.set(id, { ...preserved, worldId, shipId, bed: row.bed, ...(sectionId ? { sectionId } : {}) })
  }
  const assignments = state.assignments.map(item => item.worldId === worldId && updates.has(item.bed.id) ? updates.get(item.bed.id)! : item)
  for (const [id, item] of updates) if (!state.assignments.some(previous => previous.worldId === worldId && previous.bed.id === id)) assignments.push(item)
  if (assignments.length > QUARTERS_ASSIGNMENT_LIMIT) throw new Error(`The saved bed limit is ${QUARTERS_ASSIGNMENT_LIMIT}. No beds were moved.`)
  return { ...state, assignments }
}

export function saveBedAssignment(state: QuartersState, input: BedAssignment, moveOwner = false): QuartersState {
  const assignment = { ...input, label: cleanLabel(input.label, 120, true) }
  if (assignment.designation !== undefined && !['captain', 'crew', 'passenger', 'medical'].includes(assignment.designation)) throw new Error('Choose Captain, Crew, Passenger, Medical, or Not designated.')
  if (assignment.passengerAvailable !== undefined && typeof assignment.passengerAvailable !== 'boolean') throw new Error('Passenger availability must be checked or unchecked.')
  if (assignment.sectionId && !state.sections.some(section => section.id === assignment.sectionId && section.worldId === assignment.worldId && section.shipId === assignment.shipId)) throw new Error('Choose a section on this ship, or Unassigned.')
  const exists = state.assignments.some(item => bedKey(item.worldId, item.bed.id) === bedKey(assignment.worldId, assignment.bed.id))
  if (!exists && state.assignments.length >= QUARTERS_ASSIGNMENT_LIMIT) throw new Error(`The saved bed limit is ${QUARTERS_ASSIGNMENT_LIMIT}.`)
  const previous = assignment.owner && findOwnerBed(state, assignment.worldId, assignment.owner, assignment.bed.id)
  if (previous && !moveOwner) throw new Error('This person already has a bed. Confirm moving the assignment first.')
  const assignments = state.assignments.filter(item => bedKey(item.worldId, item.bed.id) !== bedKey(assignment.worldId, assignment.bed.id)).map(item => {
    if (assignment.owner && item.worldId === assignment.worldId && item.owner?.kind === assignment.owner.kind && item.owner.id === assignment.owner.id) {
      const { owner: _removed, ...preserved } = item
      return preserved
    }
    return item
  })
  return { ...state, assignments: [...assignments, assignment] }
}

export function quartersPeople(crew: { id: string; name: string; employment?: string; clearance: string }[], passengers: { id: string; name: string; status: string }[]): QuartersPerson[] {
  return [
    ...crew.map(person => ({ kind: 'crew' as const, id: person.id, name: person.name, eligible: person.employment ? person.employment === 'hired' : !['Applicant', 'Candidate'].includes(person.clearance) })),
    ...passengers.map(person => ({ kind: 'passenger' as const, id: person.id, name: person.name, eligible: !['delivered', 'declined'].includes(person.status.toLowerCase()) })),
  ]
}
