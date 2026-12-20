// Observations never change berth assignments or game blocks.
const fail = message => Object.assign(new Error(message), { status: 400 })
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = (value, maximum, empty = false) => typeof value === 'string' && (empty || value.trim().length > 0) && value.length <= maximum && !/[\u0000-\u001f\u007f]/.test(value)
const identity = value => typeof value === 'string' && /^[A-Za-z0-9:_-]{1,160}$/.test(value)
const world = value => typeof value === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(value)
const grid = value => typeof value === 'string' && /^se--?\d{1,20}$/.test(value)
const only = (value, keys) => Object.keys(value).every(key => keys.includes(key))

export function validateDetectedBed(bed) {
  if (!object(bed) || !only(bed, ['id','gridId','gridName','name','definitionId','x','y','z','functional','integrity']) || !identity(bed.id) || !grid(bed.gridId)
    || !text(bed.gridName, 160) || !text(bed.name, 160) || !text(bed.definitionId, 160)
    || !['x','y','z'].every(axis => typeof bed[axis] === 'number' && Number.isFinite(bed[axis]) && Math.abs(bed[axis]) <= 1e12)
    || typeof bed.functional !== 'boolean' || typeof bed.integrity !== 'number' || !Number.isFinite(bed.integrity) || bed.integrity < 0 || bed.integrity > 1) throw fail('Invalid detected bed.')
  return bed
}

export function validateBedScan(scan, packet) {
  if (!object(scan) || !only(scan, ['version','shipId','shipName','scannedAt','complete','beds']) || scan.version !== 1 || !grid(scan.shipId) || !text(scan.shipName, 160)
    || typeof scan.complete !== 'boolean' || !Array.isArray(scan.beds) || scan.beds.length > 512
    || typeof scan.scannedAt !== 'string' || scan.scannedAt.length > 40 || !Number.isFinite(Date.parse(scan.scannedAt))
    || Date.parse(scan.scannedAt) > Date.now() + 60000) throw fail('Invalid bed scan.')
  if (packet && (packet.source !== 'local-mod' || !world(packet.worldId) || ['unassigned-world','hosted-world'].includes(packet.worldId)
    || typeof packet.stamp !== 'string' || !Number.isFinite(Date.parse(packet.stamp)) || Date.parse(scan.scannedAt) > Date.parse(packet.stamp) + 1000)) throw fail('Bed scans require timestamped world-mod telemetry.')
  const ids = new Set()
  for (const bed of scan.beds) {
    validateDetectedBed(bed)
    if (ids.has(bed.id)) throw fail('Duplicate bed identity in scan.')
    ids.add(bed.id)
  }
  return scan
}

export function validateQuartersState(value) {
  if (!object(value) || !only(value, ['sections','assignments','retiredShips']) || !Array.isArray(value.sections) || value.sections.length > 128 || !Array.isArray(value.assignments) || value.assignments.length > 2048) throw fail('Invalid quarters records.')
  if (value.retiredShips !== undefined) {
    if (!Array.isArray(value.retiredShips) || value.retiredShips.length > 128) throw fail('Invalid retired quarters ships.')
    const retired = new Set()
    for (const item of value.retiredShips) {
      if (!object(item) || !only(item, ['worldId','shipId','replacedByShipId']) || !world(item.worldId) || !grid(item.shipId) || !grid(item.replacedByShipId) || item.shipId === item.replacedByShipId) throw fail('Invalid retired quarters ship.')
      const key = `${item.worldId}:${item.shipId}`
      if (retired.has(key)) throw fail('Duplicate retired quarters ship.')
      retired.add(key)
    }
  }
  const sections = new Map(), beds = new Set(), owners = new Set()
  for (const section of value.sections) {
    if (!object(section) || !only(section, ['id','worldId','shipId','label']) || !identity(section.id) || !world(section.worldId) || !grid(section.shipId) || !text(section.label, 80)) throw fail('Invalid quarters section.')
    const key = section.worldId + ':' + section.id
    if (sections.has(key)) throw fail('Duplicate quarters section.')
    sections.set(key, section)
  }
  for (const assignment of value.assignments) {
    if (!object(assignment) || !only(assignment, ['worldId','shipId','bed','label','sectionId','owner','designation','passengerAvailable']) || !world(assignment.worldId) || !grid(assignment.shipId) || !text(assignment.label, 120, true)) throw fail('Invalid bed assignment.')
    if (assignment.designation !== undefined && !['captain','crew','passenger','medical'].includes(assignment.designation)) throw fail('Invalid bed designation.')
    if (assignment.passengerAvailable !== undefined && typeof assignment.passengerAvailable !== 'boolean') throw fail('Invalid passenger availability.')
    validateDetectedBed(assignment.bed)
    const key = assignment.worldId + ':' + assignment.bed.id
    if (beds.has(key)) throw fail('A bed can have only one assignment record.')
    beds.add(key)
    if (assignment.sectionId !== undefined) {
      const section = sections.get(assignment.worldId + ':' + assignment.sectionId)
      if (!section || section.shipId !== assignment.shipId) throw fail('The bed section belongs to another ship or was removed.')
    }
    if (assignment.owner !== undefined) {
      if (!object(assignment.owner) || !only(assignment.owner, ['kind','id']) || !['crew','passenger'].includes(assignment.owner.kind) || !identity(assignment.owner.id)) throw fail('Invalid berth owner.')
      const owner = assignment.worldId + ':' + assignment.owner.kind + ':' + assignment.owner.id
      if (owners.has(owner)) throw fail('A person can be assigned only one bed in this world.')
      owners.add(owner)
    }
  }
  return value
}

// A single Covenant identity can have both an employment and a patient/passenger
// file. Never let that distinction create a second berth through an older client
// or direct API write. Existing legacy conflicts may be retained unchanged while
// unrelated records are edited; they are never silently repaired or discarded.
export function validateCovenantBerthChanges(next, previous = {}) {
  const conflicts = state => {
    const result = new Set()
    for (const person of state['shipos-covenant']?.people || []) {
      if (!person.crewId || !person.passengerId) continue
      const worlds = new Map()
      for (const assignment of state['shipos-quarters']?.assignments || []) {
        const owner = assignment.owner
        if (!owner || !(owner.kind === 'crew' && owner.id === person.crewId || owner.kind === 'passenger' && owner.id === person.passengerId)) continue
        const beds = worlds.get(assignment.worldId) || []
        beds.push([assignment.bed.id, owner.kind, owner.id])
        worlds.set(assignment.worldId, beds)
      }
      for (const [worldId, beds] of worlds) if (beds.length > 1) result.add(JSON.stringify([worldId, person.crewId, person.passengerId, beds.sort((a, b) => a[0].localeCompare(b[0]))]))
    }
    return result
  }
  const existing = conflicts(previous)
  for (const key of conflicts(next)) if (!existing.has(key)) throw fail('This Covenant contact has both crew and passenger records but may own only one bed per world. Review their current berth before assigning another.')
}

export function createBedStore(db) {
  db.exec('CREATE TABLE IF NOT EXISTS bed_scans (worldId TEXT NOT NULL, shipId TEXT NOT NULL, scannedAt INTEGER NOT NULL, scan TEXT NOT NULL, PRIMARY KEY(worldId,shipId))')
  return {
    observe(packet) {
      if (!packet.bedScan) return false
      const scan = validateBedScan(packet.bedScan, packet)
      const timestamp = Date.parse(scan.scannedAt)
      // The single-player scanner reports one controlled ship at a time. Do not
      // replay a delayed snapshot after observing a newer ship in the same world.
      const latest = db.prepare('SELECT MAX(scannedAt) AS scannedAt FROM bed_scans WHERE worldId=?').get(packet.worldId)
      if (latest?.scannedAt != null && latest.scannedAt >= timestamp) return false
      const observedIds = new Set(scan.beds.map(bed => bed.id))
      for (const row of db.prepare('SELECT shipId,scan FROM bed_scans WHERE worldId=? AND shipId<>?').all(packet.worldId, scan.shipId)) {
        const older = JSON.parse(row.scan)
        const remaining = older.beds.filter(bed => !observedIds.has(bed.id))
        if (remaining.length === older.beds.length) continue
        // A detached subgrid must not reappear on its former ship when its new
        // ship later reports zero beds. User-owned annotations stay untouched.
        db.prepare('UPDATE bed_scans SET scan=? WHERE worldId=? AND shipId=?').run(JSON.stringify({ ...older, beds: remaining, complete: false }), packet.worldId, row.shipId)
      }
      db.prepare('INSERT INTO bed_scans VALUES (?,?,?,?) ON CONFLICT(worldId,shipId) DO UPDATE SET scannedAt=excluded.scannedAt,scan=excluded.scan').run(packet.worldId, scan.shipId, timestamp, JSON.stringify(scan))
      // Bound observation storage independently of user-owned assignment records.
      db.prepare('DELETE FROM bed_scans WHERE rowid NOT IN (SELECT rowid FROM bed_scans ORDER BY scannedAt DESC LIMIT 128)').run()
      return true
    },
    read(worldId) {
      if (!world(worldId)) throw fail('Invalid quarters world.')
      return { worldId, scans: db.prepare('SELECT scan FROM bed_scans WHERE worldId=? ORDER BY scannedAt DESC LIMIT 128').all(worldId).map(row => JSON.parse(row.scan)) }
    },
  }
}
