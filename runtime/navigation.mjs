import { randomUUID } from 'node:crypto'

const fail = (status, message) => Object.assign(new Error(message), { status })
export const navigationFileName = 'ShipOSLocalTelemetry.navigation.txt'
export const validNavigationWorld = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(value) && !['unassigned-world', 'hosted-world'].includes(value)
const text = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value)

export function validateNavigationPlan(plan) {
  if (plan === null) return null
  const d = plan?.destination
  if (!d || !text(d.id, 160) || !text(d.name, 120) || !['body', 'relay', 'ship', 'station', 'gps', 'asteroid', 'radar', 'signal', 'waypoint', 'custom'].includes(d.kind)
    || !['x', 'y', 'z'].every(axis => typeof d[axis] === 'number' && Number.isFinite(d[axis]) && Math.abs(d[axis]) <= 1e12)
    || typeof plan.cruiseSpeed !== 'number' || !Number.isFinite(plan.cruiseSpeed) || plan.cruiseSpeed < 1 || plan.cruiseSpeed > 10000) throw fail(400, 'Choose a valid destination and cruise speed between 1 and 10,000 m/s.')
  // Deliberately copy only display data. Never accept arbitrary commands or block actions.
  return { destination: { id: d.id, name: d.name, kind: d.kind, x: d.x, y: d.y, z: d.z }, cruiseSpeed: plan.cruiseSpeed }
}

export function createNavigationStore(db, authority) {
  db.exec(`CREATE TABLE IF NOT EXISTS navigation_plans(worldId TEXT PRIMARY KEY, revision TEXT NOT NULL, sequence INTEGER NOT NULL, plan TEXT NOT NULL, updatedAt TEXT NOT NULL);`)
  const read = worldId => {
    if (!validNavigationWorld(worldId)) throw fail(409, 'Wait for telemetry with a stable game world identity.')
    db.prepare('INSERT OR IGNORE INTO navigation_plans VALUES (?,?,0,?,?)').run(worldId, randomUUID(), 'null', new Date().toISOString())
    const row = db.prepare('SELECT * FROM navigation_plans WHERE worldId=?').get(worldId)
    return { ...row, plan: JSON.parse(row.plan), authority }
  }
  const write = body => {
    const current = read(body.worldId)
    const plan = validateNavigationPlan(body.plan)
    if (body.expectedRevision !== current.revision || body.authority !== authority) throw fail(409, 'The flight path changed on another console. Review the current route and project again.')
    db.prepare('UPDATE navigation_plans SET revision=?,sequence=sequence+1,plan=?,updatedAt=? WHERE worldId=?').run(randomUUID(), JSON.stringify(plan), new Date().toISOString(), body.worldId)
    return read(body.worldId)
  }
  return { read, write }
}

export function navigationEnvelope(state, packet, synchronized = true) {
  if (!state || !packet?.sessionId || state.worldId !== packet.worldId) return null
  const plan = state.plan, destination = plan?.destination
  return {
    version: '1', world: state.worldId, session: packet.sessionId, revision: state.revision,
    expires: new Date(Date.now() + 15000).toISOString(), active: plan ? '1' : '0', synced: synchronized ? '1' : '0',
    name: Buffer.from(destination?.name || '', 'utf8').toString('base64'),
    x: String(destination?.x ?? 0), y: String(destination?.y ?? 0), z: String(destination?.z ?? 0), speed: String(plan?.cruiseSpeed || 100),
  }
}

export function serializeNavigation(envelope) {
  const keys = ['version', 'world', 'session', 'revision', 'expires', 'active', 'synced', 'name', 'x', 'y', 'z', 'speed']
  if (!envelope || keys.some(key => typeof envelope[key] !== 'string' || /[\r\n]/.test(envelope[key]) || envelope[key].length > 512)) throw Error('Invalid navigation display envelope.')
  return keys.map(key => `${key}=${envelope[key]}`).join('\n') + '\n'
}
