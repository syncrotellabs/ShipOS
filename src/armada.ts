import type { TaggedGridTelemetry } from './ShipOSPage'

export type ArmadaPoint = { id: string; name: string; x: number; y: number; z: number }
export type ArmadaCourse = { waypoints: ArmadaPoint[]; cruiseSpeed: number; updatedAt: string }
export type ArmadaVessel = {
  id: string; worldId: string; callsign: string; role: 'ship' | 'drone' | 'station' | 'satellite' | 'shuttle' | 'carrier' | 'support'
  taskGroup: string; color: string; captainId: string; contactIds: string[]; mission: string; course?: ArmadaCourse
}
export type ArmadaState = { vessels: ArmadaVessel[] }
export type FleetObservation = { grid: TaggedGridTelemetry; observedAt: string; sessionId: string; reporting: boolean }
export type FleetSnapshot = { worldId: string; observations: FleetObservation[]; eligibleCount: number | null; limit: number }
export type ArmadaMotionPoint = ArmadaPoint & { velocityX?: number; velocityY?: number; velocityZ?: number }

export function armadaRelativeMotion(from: ArmadaMotionPoint, to: ArmadaMotionPoint) {
  const offset = [to.x - from.x, to.y - from.y, to.z - from.z]
  const distance = Math.hypot(...offset)
  if (![from.velocityX, from.velocityY, from.velocityZ, to.velocityX, to.velocityY, to.velocityZ].every(Number.isFinite)) return { distance, relativeSpeed: null, rangeRate: null }
  const vector = [to.velocityX! - from.velocityX!, to.velocityY! - from.velocityY!, to.velocityZ! - from.velocityZ!]
  return { distance, relativeSpeed: Math.hypot(...vector), rangeRate: distance ? offset.reduce((sum, axis, i) => sum + axis * vector[i], 0) / distance : 0 }
}

export function fleetIsLive(observation: FleetObservation, now = Date.now()) {
  const age = now - Date.parse(observation.observedAt)
  return observation.reporting && Number.isFinite(age) && age >= -5000 && age < 15000
}
export function armadaDistance(points: readonly { x: number; y: number; z: number }[]) {
  return points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.x - points[i].x, point.y - points[i].y, point.z - points[i].z), 0)
}
export function armadaEta(meters: number, speed: number) {
  if (!Number.isFinite(meters) || !Number.isFinite(speed) || speed <= 0) return 'Unknown'
  const minutes = Math.ceil(meters / speed / 60)
  if (minutes < 60) return `${minutes}m`
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  return `${Math.floor(minutes / 1440)}d ${Math.floor(minutes % 1440 / 60)}h`
}
export function armadaRecord(state: ArmadaState, worldId: string, grid: TaggedGridTelemetry): ArmadaVessel {
  return state.vessels.find(item => item.worldId === worldId && item.id === grid.id)
    || { id: grid.id, worldId, callsign: '', role: grid.kind, taskGroup: '', color: '#7de8d2', captainId: '', contactIds: [], mission: '' }
}
/** Display-only alias; never change the game's entity identity or enrollment tag. */
export function armadaDisplayName(state: ArmadaState, worldId: string, grid: Pick<TaggedGridTelemetry, 'id' | 'name'>) {
  return state.vessels.find(item => item.worldId === worldId && item.id === grid.id)?.callsign.trim() || grid.name
}
export function normalizeArmadaCallsign(value: string) {
  if (typeof value !== 'string' || value.length > 80 || /[\u0000-\u001f\u007f]/.test(value)) throw Error('Use a display name of at most 80 characters, without control characters.')
  return value.trim()
}
export function putArmadaRecord(state: ArmadaState, record: ArmadaVessel): ArmadaState {
  const exists = state.vessels.some(item => item.worldId === record.worldId && item.id === record.id)
  if (!exists && state.vessels.length >= 512) throw Error('Armada register is full (512 records).')
  return { vessels: exists ? state.vessels.map(item => item.worldId === record.worldId && item.id === record.id ? record : item) : [...state.vessels, record] }
}
