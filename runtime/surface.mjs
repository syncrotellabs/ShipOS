import { validateSurfaceSurvey, surfaceDirection, surfaceKey, unit, sub, SURFACE_VIEW_LIMIT } from './surface-domain.mjs'

// Observation cache, separate from authored missions. World/planet identity never comes from browser state.
export function createSurfaceStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS surface_planets(worldId TEXT NOT NULL,planetId TEXT NOT NULL,planet TEXT NOT NULL,updatedAt TEXT NOT NULL,PRIMARY KEY(worldId,planetId));
    CREATE TABLE IF NOT EXISTS surface_cells(revision INTEGER PRIMARY KEY AUTOINCREMENT,worldId TEXT NOT NULL,planetId TEXT NOT NULL,cellKey TEXT NOT NULL,ux REAL NOT NULL,uy REAL NOT NULL,uz REAL NOT NULL,sampledAt TEXT NOT NULL,cell TEXT NOT NULL,UNIQUE(worldId,planetId,cellKey));
    CREATE INDEX IF NOT EXISTS surface_view ON surface_cells(worldId,planetId,ux);
    CREATE INDEX IF NOT EXISTS surface_relay ON surface_cells(worldId,planetId,revision);`)
  let writes = 0
  function observe(packet) {
    if (!packet.surfaceSurvey) return false
    const survey = validateSurfaceSurvey(packet.surfaceSurvey, packet), p = survey.planet
    const old = db.prepare('SELECT planet FROM surface_planets WHERE worldId=? AND planetId=?').get(packet.worldId, p.id)
    if (old) {
      const previous = JSON.parse(old.planet)
      if (['x','y','z'].some(axis => previous.center[axis] !== p.center[axis]) || previous.radius !== p.radius || previous.divisions !== p.divisions) throw Object.assign(Error('Surface planet geometry changed; refusing to mix charts.'), { status: 409 })
    }
    db.exec('SAVEPOINT surface_observe')
    try {
    db.prepare('INSERT INTO surface_planets VALUES (?,?,?,?) ON CONFLICT(worldId,planetId) DO UPDATE SET planet=excluded.planet,updatedAt=MAX(updatedAt,excluded.updatedAt)').run(packet.worldId, p.id, JSON.stringify(p), packet.stamp)
    const get = db.prepare('SELECT sampledAt FROM surface_cells WHERE worldId=? AND planetId=? AND cellKey=?')
    const remove = db.prepare('DELETE FROM surface_cells WHERE worldId=? AND planetId=? AND cellKey=?')
    const insert = db.prepare('INSERT INTO surface_cells(worldId,planetId,cellKey,ux,uy,uz,sampledAt,cell) VALUES (?,?,?,?,?,?,?,?)')
    for (const cell of survey.cells) {
      const key = surfaceKey(cell), oldCell = get.get(packet.worldId, p.id, key)
      if (oldCell && Date.parse(oldCell.sampledAt) >= Date.parse(cell.sampledAt)) continue
      const direction = surfaceDirection(cell.face, cell.i, cell.j, p.divisions)
      remove.run(packet.worldId, p.id, key)
      insert.run(packet.worldId, p.id, key, direction.x, direction.y, direction.z, new Date(cell.sampledAt).toISOString(), JSON.stringify(cell))
    }
    if (++writes % 20 === 0) {
      // Bounded, recoverable-by-resurvey observations; no quarters or mission data is pruned.
      db.prepare('DELETE FROM surface_cells WHERE revision NOT IN (SELECT revision FROM surface_cells ORDER BY revision DESC LIMIT 50000)').run()
      db.prepare('DELETE FROM surface_planets WHERE rowid NOT IN (SELECT rowid FROM surface_planets ORDER BY updatedAt DESC LIMIT 64)').run()
      db.prepare('DELETE FROM surface_cells WHERE NOT EXISTS (SELECT 1 FROM surface_planets p WHERE p.worldId=surface_cells.worldId AND p.planetId=surface_cells.planetId)').run()
    }
    db.exec('RELEASE surface_observe')
    return true
    } catch (error) {
      db.exec('ROLLBACK TO surface_observe; RELEASE surface_observe')
      throw error
    }
  }
  function read(worldId, packet) {
    const requested = packet?.surfaceSurvey?.planet?.id
    const row = requested
      ? db.prepare('SELECT planet,updatedAt FROM surface_planets WHERE worldId=? AND planetId=?').get(worldId, requested)
      : db.prepare('SELECT planet,updatedAt FROM surface_planets WHERE worldId=? ORDER BY updatedAt DESC LIMIT 1').get(worldId)
    const empty = { scope: worldId, planet: null, cells: [], truncated: false, updatedAt: null }
    if (!row || !packet || !['x','y','z'].every(key => Number.isFinite(packet[key]))) return empty
    const planet = JSON.parse(row.planet), direction = unit(sub(packet, planet.center))
    if (!direction) return empty
    const delta = Math.min(2, 6500 / planet.radius)
    const records = db.prepare('SELECT cell FROM surface_cells WHERE worldId=? AND planetId=? AND ux BETWEEN ? AND ? AND uy BETWEEN ? AND ? AND uz BETWEEN ? AND ? ORDER BY revision DESC LIMIT ?').all(worldId, planet.id, direction.x-delta, direction.x+delta, direction.y-delta, direction.y+delta, direction.z-delta, direction.z+delta, SURFACE_VIEW_LIMIT + 1)
    return { scope: worldId, planet, cells: records.slice(0,SURFACE_VIEW_LIMIT).map(item=>JSON.parse(item.cell)), truncated: records.length > SURFACE_VIEW_LIMIT, updatedAt: row.updatedAt }
  }
  function relayBatch(packet, cursor = 0) {
    const survey = packet?.surfaceSurvey
    if (!survey) return { packet, cursor }
    const rows = db.prepare('SELECT revision,cell FROM surface_cells WHERE worldId=? AND planetId=? AND revision>? ORDER BY revision LIMIT 64').all(packet.worldId, survey.planet.id, cursor)
    const cells = new Map(rows.map(row => { const cell = JSON.parse(row.cell); return [surfaceKey(cell),cell] }))
    for (const cell of survey.cells) {
      const old = cells.get(surfaceKey(cell))
      if (!old || Date.parse(cell.sampledAt) > Date.parse(old.sampledAt)) cells.set(surfaceKey(cell), cell)
    }
    return { packet: { ...packet, surfaceSurvey: { ...survey, cells: [...cells.values()].slice(0,256) } }, cursor: rows.at(-1)?.revision || cursor }
  }
  return { observe, read, relayBatch }
}

export function publicSurfaceSnapshot(snapshot, scope) {
  // Explicit projection; no world IDs, block IDs, missions, owners, or terrain storage paths.
  const p = snapshot.planet
  return { scope, planet: p ? { id: scope, name: p.name, center: { x:p.center.x,y:p.center.y,z:p.center.z }, radius:p.radius,divisions:p.divisions } : null,
    cells: snapshot.cells.map(c=>({face:c.face,i:c.i,j:c.j,x:c.x,y:c.y,z:c.z,source:c.source,sampledAt:c.sampledAt})), truncated:snapshot.truncated,updatedAt:snapshot.updatedAt }
}
