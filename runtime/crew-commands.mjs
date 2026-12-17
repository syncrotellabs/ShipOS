import { randomUUID } from 'node:crypto'
import { buildNpcDeploymentPlan, npcProfile } from './npc-deployment.mjs'

const fail = message => Object.assign(Error(message), { status: 409 })
const identity = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{8,100}$/.test(value)
const roles = ['CREW', 'REPAIR', 'COMBAT', 'SCAVENGER']
const models = ['Default_Astronaut', 'Default_Astronaut_Female']
export const crewCommandName = 'ShipOSLocalTelemetry.crew-command.txt'
export const crewResultName = 'ShipOSLocalTelemetry.crew-result.txt'

export function serializeCrewEnvelope(value) {
  // Explicit fields: never turn arbitrary server data into a game command.
  if (!value || value.version !== '1' || !identity(value.id) || !identity(value.crewId)
    || !identity(value.session) || !identity(value.world)
    || !Number.isFinite(Date.parse(value.expires))) throw Error('Invalid crew command envelope.')
  const fields = ['version', 'id', 'crewId', 'session', 'world', 'expires']
  if (value.kind === 'credits') {
    if (!Number.isSafeInteger(Number(value.amount)) || Number(value.amount) < 1 || Number(value.amount) > 1_000_000_000) throw Error('Invalid credit amount.')
    fields.push('kind', 'amount')
  } else {
    if ((value.kind && value.kind !== 'crew') || !roles.includes(value.role) || !models.includes(value.model) || !/^#[a-fA-F0-9]{6}$/.test(value.color) || typeof value.name !== 'string' || !/^[A-Za-z0-9+/=]{1,440}$/.test(value.name)) throw Error('Invalid NPC parameters.')
    fields.push('name', 'role', 'model', 'color')
  }
  return fields.map(key => `${key}=${value[key]}`).join('\n') + '\n'
}

export function createCrewCommands(db, context, clock = Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS crew_commands (
    id TEXT PRIMARY KEY, worldId TEXT NOT NULL, sessionId TEXT NOT NULL, crewId TEXT NOT NULL,
    deviceId TEXT, envelope TEXT NOT NULL, status TEXT NOT NULL, message TEXT NOT NULL,
    entityId TEXT, createdAt INTEGER NOT NULL, expires INTEGER NOT NULL
  );`)
  const expire = () => {
    db.prepare("UPDATE crew_commands SET status='failed',message='Request expired before delivery. Request again when ready.' WHERE status='queued' AND expires<?").run(clock())
    db.prepare("UPDATE crew_commands SET status='unconfirmed',message='No final game result received. Do not spawn again until you have checked in game; this request may have executed.' WHERE status='awaiting-approval' AND expires<?").run(clock())
  }
  const publicRow = row => ({ id: row.id, crewId: row.crewId, kind: JSON.parse(row.envelope).kind || 'crew', status: row.status, message: row.message, entityId: row.entityId || undefined })
  const availability = (credits = false) => {
    const { packet, worldId, transport } = context()
    const age = clock() - Date.parse(packet?.stamp || '')
    let reason = 'AiEnabled ready. Stand on foot in a clear, safe area before approving a spawn in game.'
    if (!packet || !Number.isFinite(age) || age < -5000 || age > 15000) reason = 'Waiting for fresh game telemetry.'
    else if (packet.source !== 'local-mod' || packet.worldId !== worldId || !identity(packet.sessionId)) reason = 'NPC deployment requires a live identified world from the local mod.'
    else if (!transport) reason = 'No local game-file or authenticated gaming-PC bridge connection.'
    else if (packet.crewSupport?.protocol !== 1) reason = 'Update the ShipOS telemetry mod and reload the world for AiEnabled support.'
    else if (credits ? !packet.crewSupport.creditsReady : !packet.crewSupport.ready) reason = credits ? 'In-game credits require a local single-player world with a player bank account.' : packet.crewSupport.reason || 'AiEnabled is not ready in this world.'
    else return { available: true, reason: credits ? 'Game credits available. In-game approval is required; the ShipOS entry follows game confirmation.' : reason }
    return { available: false, reason }
  }
  const status = () => {
    expire()
    return { ...availability(), credits: availability(true), requests: db.prepare('SELECT * FROM crew_commands WHERE worldId=? ORDER BY createdAt DESC LIMIT 500').all(context().worldId).map(publicRow) }
  }
  const plan = ({ worldId, crewId } = {}) => {
    expire()
    const current = context()
    if (worldId !== current.worldId) throw fail('The game world changed. Reload before reviewing crew.')
    if (!identity(crewId)) throw fail('Choose a saved crew profile.')
    const previous = db.prepare('SELECT * FROM crew_commands WHERE worldId=? AND crewId=? ORDER BY createdAt DESC LIMIT 1').get(worldId, crewId)
    const pending = Boolean(db.prepare("SELECT 1 FROM crew_commands WHERE worldId=? AND status IN ('queued','awaiting-approval')").get(worldId))
    return buildNpcDeploymentPlan(current, crewId, availability(), previous && publicRow(previous), pending)
  }
  const request = ({ worldId, crewId, fingerprint } = {}) => {
    expire()
    const current = context()
    if (worldId !== current.worldId) throw fail('The game world changed. Reload before deploying crew.')
    const ready = availability()
    if (!ready.available) throw fail(ready.reason)
    let profile
    try { profile = npcProfile(current.state['shipos-crew-roster']?.find(item => item.id === crewId)) } catch (error) { throw fail(error.message) }
    const existing = db.prepare("SELECT * FROM crew_commands WHERE worldId=? AND crewId=? AND status!='failed' ORDER BY createdAt DESC LIMIT 1").get(worldId, crewId)
    if (existing) return publicRow(existing)
    if (db.prepare("SELECT 1 FROM crew_commands WHERE worldId=? AND status IN ('queued','awaiting-approval')").get(worldId)) throw fail('Finish or cancel the pending crew request in game first.')
    if (fingerprint !== undefined && fingerprint !== plan({ worldId, crewId }).fingerprint) throw fail('The saved profile, berth, or game connection changed. Refresh the deployment review before requesting an NPC.')
    const { name, role, model, color } = profile
    const now = clock(), expires = now + 120000, id = `crew-${randomUUID()}`
    const envelope = { version: '1', id, crewId, session: current.packet.sessionId, world: worldId, expires: new Date(expires).toISOString(), name: Buffer.from(name).toString('base64'), role, model, color }
    serializeCrewEnvelope(envelope)
    const message = 'Requested. In game, stand on foot in a safe clear area and type /shipos crew approve within two minutes. Use /shipos crew cancel to decline.'
    db.prepare('INSERT INTO crew_commands VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, worldId, envelope.session, crewId, current.deviceId, JSON.stringify(envelope), 'queued', message, null, now, expires)
    return { id, crewId, status: 'queued', message }
  }
  const deliver = deviceId => {
    expire()
    const current = context()
    if (deviceId !== current.deviceId || !current.packet) return null
    const row = db.prepare("SELECT * FROM crew_commands WHERE deviceId IS ? AND worldId=? AND sessionId=? AND status IN ('queued','awaiting-approval') ORDER BY createdAt LIMIT 1").get(deviceId, current.worldId, current.packet.sessionId)
    if (!row) return null
    if (!availability(JSON.parse(row.envelope).kind === 'credits').available) return null
    db.prepare("UPDATE crew_commands SET status='awaiting-approval' WHERE id=?").run(row.id)
    return JSON.parse(row.envelope)
  }
  const accept = (result, deviceId) => {
    if (!result || typeof result !== 'object' || JSON.stringify(result).length > 4096 || result.version !== '1' || !identity(result.id)) return false
    const row = db.prepare('SELECT * FROM crew_commands WHERE id=?').get(result.id)
    if (!row || row.deviceId !== deviceId || row.sessionId !== result.session || row.worldId !== result.world) return false
    if (!['confirmed', 'failed', 'unconfirmed'].includes(result.status)) return false
    if (result.status === 'confirmed') {
      const envelope = JSON.parse(row.envelope)
      if (envelope.kind === 'credits') {
        if (!/^\d{1,19}$/.test(result.balanceBefore || '') || !/^\d{1,19}$/.test(result.balanceAfter || '') || BigInt(result.balanceAfter) - BigInt(result.balanceBefore) !== BigInt(envelope.amount)) return false
      } else if (!/^-?[1-9]\d{0,18}$/.test(result.entityId || '')) return false
    }
    if (!['awaiting-approval', 'unconfirmed'].includes(row.status)) return ['confirmed', 'failed'].includes(row.status)
    const message = Buffer.from(String(result.message || ''), 'base64').toString('utf8').replace(/[\x00-\x1f]/g, ' ').slice(0, 600)
    db.prepare('UPDATE crew_commands SET status=?,message=?,entityId=? WHERE id=?').run(result.status, message || 'Game result received.', result.status === 'confirmed' ? result.entityId || null : null, row.id)
    return true
  }
  const requestCredits = ({ worldId, amount, requestId } = {}) => {
    expire()
    const current = context(), ready = availability(true)
    if (worldId !== current.worldId) throw fail('The world changed; reload before adding credits.')
    if (!identity(requestId) || !Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000_000) throw fail('Enter a whole amount from 1 to 1,000,000,000 credits.')
    const id = `funds-${requestId}`
    const previous = db.prepare('SELECT * FROM crew_commands WHERE id=? AND worldId=?').get(id, worldId)
    if (previous) {
      if (Number(JSON.parse(previous.envelope).amount) !== amount) throw fail('This retry belongs to a different credit amount. Check the existing request before starting another.')
      return publicRow(previous)
    }
    if (!ready.available) throw fail(ready.reason)
    if (db.prepare("SELECT 1 FROM crew_commands WHERE worldId=? AND (status IN ('queued','awaiting-approval') OR (crewId='credits-wallet' AND status='unconfirmed'))").get(worldId)) throw fail('Finish the pending game action first. An unconfirmed credit request must be checked in game before adding more.')
    const now = clock(), expires = now + 120000
    const envelope = { version: '1', id, crewId: 'credits-wallet', kind: 'credits', amount: String(amount), session: current.packet.sessionId, world: worldId, expires: new Date(expires).toISOString() }
    serializeCrewEnvelope(envelope)
    const message = `Request to add ${amount.toLocaleString()} credits. Type /shipos credits approve in game within two minutes, or /shipos credits cancel. The ShipOS ledger is credited after game confirmation.`
    db.prepare('INSERT INTO crew_commands VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, worldId, envelope.session, envelope.crewId, current.deviceId, JSON.stringify(envelope), 'queued', message, null, now, expires)
    return { id, crewId: envelope.crewId, kind: 'credits', status: 'queued', message }
  }
  return { status, plan, request, requestCredits, deliver, accept }
}
