import { createHash } from 'node:crypto'

const coordinates = ['x', 'y', 'z']
const motion = ['velocityX', 'velocityY', 'velocityZ', 'speed']
const flightNumbers = [...coordinates, ...motion, 'naturalGravity', 'surfaceAltitude', 'seaLevelAltitude', 'verticalSpeed', 'horizontalSpeed', 'gravityX', 'gravityY', 'gravityZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ', 'planetCenterX', 'planetCenterY', 'planetCenterZ', 'terrainScanRange', 'terrainScanWidth', 'terrainScanRows', 'terrainScanColumns']
const kinds = ['body', 'relay', 'ship', 'station', 'gps', 'asteroid', 'radar', 'signal', 'waypoint', 'custom']
const label = value => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f-\x9f]/g, '').slice(0, 180) : ''
const numbers = (source, keys) => Object.fromEntries(keys.filter(key => typeof source?.[key] === 'number' && Number.isFinite(source[key])).map(key => [key, source[key]]))
const identity = value => 'public-' + createHash('sha256').update(String(value)).digest('hex').slice(0, 16)
const position = value => coordinates.every(key => typeof value?.[key] === 'number' && Number.isFinite(value[key]))
export function publicFleetAliases(state, worldId) {
  // Labels were explicitly opted into the public chart. No other armada fields leave here.
  return new Map((state?.['shipos-armada']?.vessels || []).filter(vessel => vessel.worldId === worldId && /^se--?\d+$/.test(vessel.id) && typeof vessel.callsign === 'string' && vessel.callsign.trim()).map(vessel => [vessel.id, label(vessel.callsign.trim())]))
}
function contact(value, index, aliases) {
  if (!position(value)) return null
  const result = { id: identity(value.id || index), name: aliases.get(value.id) || label(value.name) || 'Contact', kind: kinds.includes(value.kind) ? value.kind : 'radar', ...numbers(value, [...coordinates, ...motion, 'radiusMeters', 'surfaceGravity']) }
  if (['owned', 'friendly', 'neutral', 'hostile', 'unknown'].includes(value.relationship)) result.relationship = value.relationship
  if (['planet-registry', 'grid', 'gps', 'radar', 'antenna', 'beacon'].includes(value.contactSource)) result.contactSource = value.contactSource
  if (typeof value.hasAtmosphere === 'boolean') result.hasAtmosphere = value.hasAtmosphere
  if (/^#[a-f0-9]{6}$/i.test(value.color || '')) result.color = value.color
  return result
}

// Public is an explicit projection, never a spread of a private telemetry/state object.
// The owner opted into map labels and exact coordinates, not notes or personnel/system data.
export function publicFlightSnapshot(packet, plan, receivedAt, now = Date.now(), aliases = new Map()) {
  if (!position(packet)) return { connected: false, receivedAt: null, packet: null, course: null }
  const stamp = typeof packet.stamp === 'string' && Number.isFinite(Date.parse(packet.stamp)) ? packet.stamp : null
  const reading = { ...numbers(packet, flightNumbers), stamp, ship: label(packet.ship || packet.grid) || 'Broadcast ship', source: 'public-flight' }
  if (packet.worldId) reading.surfaceScope = identity(packet.worldId)
  if (packet.surfaceProtocol === 1) {
    reading.surfaceProtocol = 1
    reading.surfaceStatus = packet.surfaceSurvey?.status === 'surveying' ? 'surveying' : 'standby'
    if (packet.surfaceSurvey?.planet?.id) reading.surfacePlanetId = identity(packet.worldId + ':' + packet.surfaceSurvey.planet.id)
  }
  if (typeof packet.dampeners === 'boolean') reading.dampeners = packet.dampeners
  const publicContacts = new Map()
  for (const [index, value] of (Array.isArray(packet.contacts) ? packet.contacts.slice(0, 500) : []).entries()) {
    const projected = contact(value, index, aliases)
    if (projected) publicContacts.set(projected.id, projected)
  }
  for (const [index, value] of (Array.isArray(packet.fleet) ? packet.fleet.slice(0, 128) : []).entries()) {
    const projected = contact(value, `fleet-${index}`, aliases)
    // Membership is a public marker style, not an export of the private fleet record.
    if (projected) publicContacts.set(projected.id, { ...projected, fleetMember: true })
  }
  reading.contacts = [...publicContacts.values()]
  if (Array.isArray(packet.terrainScan)) reading.terrainScan = packet.terrainScan.slice(0, 1024).map(sample => numbers(sample, ['row', 'column', 'ahead', 'lateral', 'clearance', 'surfaceDelta']))
  const destination = plan?.destination
  const course = position(destination) && typeof plan.cruiseSpeed === 'number' && Number.isFinite(plan.cruiseSpeed) && plan.cruiseSpeed > 0
    ? { destination: { id: identity(destination.id), name: aliases.get(destination.id) || label(destination.name) || 'Destination', kind: kinds.includes(destination.kind) ? destination.kind : 'waypoint', ...numbers(destination, coordinates) }, cruiseSpeed: plan.cruiseSpeed }
    : null
  return { connected: Boolean(stamp && now - Date.parse(stamp) < 30_000 && now - Date.parse(receivedAt) < 20_000), receivedAt: receivedAt || null, packet: reading, course }
}

export function publicFlightAsset(route) {
  return route === '/' || route === '/index.html'
    || /^\/assets\/[a-zA-Z0-9_-]+\.(js|css|woff2?|png|jpe?g|webp|svg)$/.test(route)
    || /^\/shipos\/textures\/planets\/[a-zA-Z0-9_-]+\.(png|jpe?g|webp)$/.test(route)
}
