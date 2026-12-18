const fail = message => Object.assign(new Error(message), { status: 400 })
const text = (value, max) => typeof value === 'string' && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
export function validateArmadaState(state) {
  if (!state || !Array.isArray(state.vessels) || state.vessels.length > 512) throw fail('Invalid armada register.')
  const seen = new Set()
  for (const vessel of state.vessels) {
    const key = `${vessel.worldId}:${vessel.id}`
    if (!/^se--?\d+$/.test(vessel.id) || !/^[a-zA-Z0-9_-]{8,80}$/.test(vessel.worldId) || seen.has(key)
      || !['ship', 'drone', 'station', 'satellite', 'shuttle', 'carrier', 'support'].includes(vessel.role)
      || !text(vessel.callsign, 80) || !text(vessel.taskGroup, 80) || !text(vessel.captainId, 160) || !text(vessel.mission, 3000)
      || !Array.isArray(vessel.contactIds) || vessel.contactIds.length > 500 || new Set(vessel.contactIds).size !== vessel.contactIds.length || vessel.contactIds.some(id => !text(id, 160) || !id)
      || !/^#[a-fA-F0-9]{6}$/.test(vessel.color)) throw fail('Invalid or duplicate armada vessel.')
    seen.add(key)
    if (vessel.course !== undefined) {
      const course = vessel.course
      if (!course || !Array.isArray(course.waypoints) || !course.waypoints.length || course.waypoints.length > 24
        || !Number.isFinite(course.cruiseSpeed) || course.cruiseSpeed < 1 || course.cruiseSpeed > 10000
        || !Number.isFinite(Date.parse(course.updatedAt))) throw fail('Invalid armada course.')
      for (const point of course.waypoints) {
        if (!point || !text(point.id, 160) || !point.id || !text(point.name, 120) || !point.name.trim()
          || !['x', 'y', 'z'].every(axis => Number.isFinite(point[axis]) && Math.abs(point[axis]) <= 1e12)) throw fail('Invalid armada waypoint.')
      }
    }
  }
}

// Stable grid IDs survive docking. Absence means not reporting, never destroyed.
// This is a bounded private observation cache, not an ownership or control grant.
export function createFleetStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS fleet_observations(worldId TEXT NOT NULL, gridId TEXT NOT NULL, observedAt TEXT NOT NULL, sessionId TEXT NOT NULL, grid TEXT NOT NULL, PRIMARY KEY(worldId,gridId));`)
  const observe = packet => {
    if (packet?.source !== 'local-mod' || !packet.worldId || !Array.isArray(packet.fleet)) return
    const upsert = db.prepare('INSERT INTO fleet_observations VALUES (?,?,?,?,?) ON CONFLICT(worldId,gridId) DO UPDATE SET observedAt=excluded.observedAt,sessionId=excluded.sessionId,grid=excluded.grid WHERE excluded.observedAt >= fleet_observations.observedAt')
    for (const grid of packet.fleet) upsert.run(packet.worldId, grid.id, packet.stamp, packet.sessionId || '', JSON.stringify(grid))
    db.prepare('DELETE FROM fleet_observations WHERE worldId=? AND gridId NOT IN (SELECT gridId FROM fleet_observations WHERE worldId=? ORDER BY observedAt DESC,gridId LIMIT 512)').run(packet.worldId, packet.worldId)
  }
  const read = (worldId, packet) => {
    const matching = packet?.worldId === worldId && packet?.source === 'local-mod'
    const ids = new Set(matching ? packet.fleet?.map(grid => grid.id) || [] : [])
    return { worldId, limit: 128, eligibleCount: matching ? packet.fleetEligibleCount ?? null : null,
      observations: db.prepare('SELECT * FROM fleet_observations WHERE worldId=? ORDER BY observedAt DESC,gridId').all(worldId).map(row => ({
        grid: JSON.parse(row.grid), observedAt: row.observedAt, sessionId: row.sessionId,
        reporting: matching && ids.has(row.gridId) && row.sessionId === (packet.sessionId || '') && row.observedAt === packet.stamp,
      })) }
  }
  return { observe, read }
}
