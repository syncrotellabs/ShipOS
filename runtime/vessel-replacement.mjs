// Explicit, captain-authorized replacement only. Never infer identity on telemetry ingestion.
import { validateQuartersState, validateCovenantBerthChanges } from './quarters.mjs'

const baseName = bed => bed.name.split(',')[0].trim()
const matches = (a, b) => baseName(a) === baseName(b) && a.definitionId === b.definitionId
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const requireValue = (condition, message) => { if (!condition) throw new Error(message) }

export function planVesselReplacement({ worldId, state, scans, sourceShipId, targetShipId }) {
  requireValue(sourceShipId !== targetShipId, 'Choose two different ship records.')
  const source = scans.find(scan => scan.shipId === sourceShipId)
  const target = scans.find(scan => scan.shipId === targetShipId)
  requireValue(source?.complete && target?.complete, 'Both replacement records need complete bed scans.')
  requireValue(target.shipName.toLowerCase().includes('[shipos]'), 'Keep the explicitly tagged [ShipOS] vessel.')
  requireValue(source.beds.length > 0 && source.beds.length === target.beds.length, 'Replacement bed counts differ; review each berth manually.')
  const mapping = new Map()
  for (const bed of source.beds) {
    const oldMatches = source.beds.filter(other => matches(bed, other))
    const newMatches = target.beds.filter(other => matches(bed, other))
    requireValue(oldMatches.length === 1 && newMatches.length === 1, `Ambiguous or missing replacement for ${bed.name}.`)
    mapping.set(bed.id, newMatches[0])
  }
  requireValue(new Set([...mapping.values()].map(bed => bed.id)).size === mapping.size, 'Replacement bed mapping is not one-to-one.')
  let maximumGeometryError = 0
  for (const first of source.beds) for (const second of source.beds) {
    maximumGeometryError = Math.max(maximumGeometryError, Math.abs(distance(first, second) - distance(mapping.get(first.id), mapping.get(second.id))))
  }
  requireValue(maximumGeometryError <= 0.05, 'Replacement bed layout differs; automatic transfer is unsafe.')
  const next = structuredClone(state)
  const quarters = next['shipos-quarters']
  requireValue(quarters && !quarters.retiredShips?.some(item => item.worldId === worldId && [sourceShipId, targetShipId].includes(item.shipId)), 'A selected ship is already retired or quarters are missing.')
  const sourceAssignments = quarters.assignments.filter(item => item.worldId === worldId && item.shipId === sourceShipId)
  for (const assignment of sourceAssignments) {
    const replacement = mapping.get(assignment.bed.id)
    requireValue(replacement, `No replacement for saved berth ${assignment.bed.name}.`)
    requireValue(!quarters.assignments.some(other => other !== assignment && other.worldId === worldId && other.bed.id === replacement.id), 'A replacement bed already has saved settings. Resolve the conflict before merging.')
    assignment.shipId = targetShipId
    // Preserve captain-authored descriptive names even when the new game copy has defaults.
    assignment.label = assignment.label || assignment.bed.name
    assignment.bed = structuredClone(replacement)
  }
  for (const section of quarters.sections) if (section.worldId === worldId && section.shipId === sourceShipId) section.shipId = targetShipId
  quarters.retiredShips = [...(quarters.retiredShips || []), { worldId, shipId: sourceShipId, replacedByShipId: targetShipId }]
  const covenant = next['shipos-covenant']
  requireValue(!covenant?.vessel || covenant.vessel.worldId === worldId, 'The registered vessel belongs to another world.')
  if (covenant?.vessel?.id === sourceShipId) {
    const targetBeds = new Set(target.beds.map(bed => bed.id))
    for (const contract of covenant.contracts || []) if (['accepted', 'aboard'].includes(contract.status)) {
      for (const reservation of contract.reservedBeds) requireValue(mapping.has(reservation.bedId) || targetBeds.has(reservation.bedId), 'An active booking references an unmapped bed. Review that reservation before replacing the ship.')
    }
  }
  if (covenant?.vessel?.id === sourceShipId) covenant.vessel = { ...covenant.vessel, id: targetShipId, name: target.shipName }
  // Keep closed voyage records as historical observations; active booking pointers follow their beds.
  for (const contract of covenant?.contracts || []) if (['accepted', 'aboard'].includes(contract.status)) {
    for (const reservation of contract.reservedBeds) if (mapping.has(reservation.bedId)) reservation.bedId = mapping.get(reservation.bedId).id
  }
  for (const passenger of next['shipos-passenger-files'] || []) {
    if (!['delivered', 'declined'].includes(passenger.status?.toLowerCase()) && mapping.has(passenger.cabin)) passenger.cabin = mapping.get(passenger.cabin).id
  }
  for (const member of next['shipos-crew-roster'] || []) if (mapping.has(member.quarters)) member.quarters = mapping.get(member.quarters).id
  const armada = next['shipos-armada']?.vessels || []
  const oldRecord = armada.find(item => item.worldId === worldId && item.id === sourceShipId)
  if (oldRecord) {
    requireValue(!armada.some(item => item.worldId === worldId && item.id === targetShipId), 'Both armada records have settings. Resolve their conflict before merging.')
    oldRecord.id = targetShipId
  }
  validateQuartersState(quarters)
  validateCovenantBerthChanges(next, state)
  return { state: next, receipt: { worldId, sourceShipId, targetShipId, sourceName: source.shipName, targetName: target.shipName, assignmentCount: sourceAssignments.length, maximumGeometryError, beds: [...mapping].map(([from, to]) => ({ from, to: to.id, name: to.name })) } }
}
