import http from 'node:http'
import { createNavigationStore } from '../runtime/navigation.mjs'
import { createBedStore, validateQuartersState, validateCovenantBerthChanges } from '../runtime/quarters.mjs'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validStateField } from '../runtime/validate.mjs'
import { validateCovenantState } from '../runtime/covenant-domain.mjs'
import { missionRecords, applyMissionRecords } from '../runtime/mission-sync.mjs'
import { validatePacket } from '../runtime/server.mjs'
import { publicFlightSnapshot, publicFlightAsset, publicFleetAliases } from './public-flight.mjs'
import { createFleetStore, validateArmadaState } from '../runtime/armada.mjs'
import { createSurfaceStore, publicSurfaceSnapshot } from '../runtime/surface.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const fail = (status, message) => Object.assign(new Error(message), { status })
const digest = value => createHash('sha256').update(value).digest('hex')
const token = () => randomBytes(32).toString('base64url')
const base64url = value => Buffer.from(value).toString('base64url')
const json = (res, status, value, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
  res.end(JSON.stringify(value))
}
const redirect = (res, location, headers = {}) => { res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...headers }); res.end() }
const cookieValue = (req, name) => new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9_-]{16,128})(?:;|$)`).exec(req.headers.cookie || '')?.[1]
const sessionCookie = (value, maxAge = 43200) => `shipos_hosted=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`
const stateCookie = (value, maxAge = 300) => `shipos_sso_state=${value}; Path=/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`

export function signWordPressAssertion(payload, sharedSecret) {
  const encoded = base64url(JSON.stringify(payload))
  return `${encoded}.${createHmac('sha256', sharedSecret).update(encoded).digest('base64url')}`
}

function verifyAssertion(assertion, sharedSecret) {
  const [encoded, signature, extra] = String(assertion || '').split('.')
  if (!encoded || !signature || extra || encoded.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(encoded) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) throw fail(401, 'Invalid WordPress assertion.')
  const expected = createHmac('sha256', sharedSecret).update(encoded).digest()
  const supplied = Buffer.from(signature, 'base64url')
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw fail(401, 'Invalid WordPress assertion.')
  let payload
  try { payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) } catch { throw fail(401, 'Invalid WordPress assertion.') }
  if (!isObject(payload)) throw fail(401, 'Invalid WordPress assertion.')
  return payload
}

function validateState(state) {
  if (!isObject(state) || Object.keys(state).length > 150) throw fail(400, 'Invalid ShipOS state.')
  for (const [key, value] of Object.entries(state)) {
    if (!/^shipos-[a-z0-9-]{1,90}$/.test(key) || key.startsWith('shipos-sync-') || !validStateField(key, value)) throw fail(400, `Invalid record structure in ${key}.`)
    if (key === 'shipos-quarters') validateQuartersState(value)
    if (key === 'shipos-armada') validateArmadaState(value)
    if (key === 'shipos-covenant') { const issues = validateCovenantState(value); if (issues.length) throw fail(400, issues[0]) }
    if (JSON.stringify(value).length > 3_000_000) throw fail(413, 'A ShipOS field is too large.')
  }
  if (JSON.stringify(state).length > 12_000_000) throw fail(413, 'ShipOS state exceeds the 12 MB limit.')
  return state
}

async function bodyJson(req, maxSize = 13_000_000) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw fail(415, 'JSON requests only.')
  const chunks = []; let size = 0
  for await (const chunk of req) { size += chunk.length; if (size > maxSize) throw fail(413, 'Request too large.'); chunks.push(chunk) }
  try { const body = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!isObject(body)) throw Error(); return body } catch { throw fail(400, 'Malformed JSON object.') }
}

export async function createHostedShipOsServer(options = {}) {
  const sharedSecret = options.sharedSecret || process.env.SHIPOS_WP_SHARED_SECRET || ''
  if (sharedSecret.length < 32) throw Error('SHIPOS_WP_SHARED_SECRET must contain at least 32 characters.')
  const publicUrl = new URL(options.publicUrl || process.env.SHIPOS_PUBLIC_URL || 'https://shipos.echoboardhq.com')
  if (publicUrl.protocol !== 'https:' && !options.allowHttp) throw Error('SHIPOS_PUBLIC_URL must use HTTPS.')
  const allowedHost = publicUrl.host
  const mainSite = options.mainSite || process.env.SHIPOS_MAIN_SITE || 'https://echoboardhq.com/'
  const wpSsoUrl = options.wpSsoUrl || process.env.SHIPOS_WP_SSO_URL || 'https://echoboardhq.com/wp-admin/admin-post.php?action=shipos_sso'
  const wpVerifyUrl = new URL(wpSsoUrl)
  wpVerifyUrl.searchParams.set('action', 'shipos_sso_verify')
  if (wpVerifyUrl.protocol !== 'https:' && !options.allowHttp) throw Error('WordPress SSO must use HTTPS.')
  const verifySession = options.verifySession || (async payload => {
    const body = JSON.stringify({ sub: payload.wpUserId, sid: payload.wpSessionHash, credential: payload.wpCredentialHash, ts: Math.floor(Date.now() / 1000) })
    try {
      const response = await fetch(wpVerifyUrl, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json', 'X-ShipOS-Signature': createHmac('sha256', sharedSecret).update(body).digest('hex') }, body,
      })
      if (!response.ok) throw Error('WordPress verifier unavailable')
      return await response.json()
    } catch { throw fail(503, 'WordPress session verification is temporarily unavailable.') }
  })
  const dataDir = options.dataDir || process.env.SHIPOS_DATA_DIR || '/var/lib/shipos'
  const staticDir = options.staticDir || path.join(root, 'dist')
  const port = options.port ?? Number(process.env.SHIPOS_PORT || 4180)
  const host = options.host || process.env.SHIPOS_HOST || '127.0.0.1'
  mkdirSync(dataDir, { recursive: true })
  const db = new DatabaseSync(path.join(dataDir, 'shipos-hosted.sqlite'))
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS worlds(id TEXT PRIMARY KEY, name TEXT NOT NULL, state TEXT NOT NULL DEFAULT '{}', revision INTEGER NOT NULL DEFAULT 0, updatedAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(tokenHash TEXT PRIMARY KEY, wpUserId TEXT NOT NULL, displayName TEXT NOT NULL, role TEXT NOT NULL, expires INTEGER NOT NULL, wpSessionHash TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS usedAssertions(jti TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS relayDevices(id TEXT PRIMARY KEY, tokenHash TEXT UNIQUE NOT NULL, label TEXT NOT NULL, createdBy TEXT NOT NULL, createdAt TEXT NOT NULL, lastSeenAt TEXT);
    CREATE TABLE IF NOT EXISTS relayPackets(id INTEGER PRIMARY KEY, relayId TEXT NOT NULL, worldId TEXT NOT NULL, stamp TEXT NOT NULL, receivedAt TEXT NOT NULL, packet TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS missionSyncWorlds(worldId TEXT PRIMARY KEY, enabledAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS missionBackups(id INTEGER PRIMARY KEY, worldId TEXT NOT NULL, name TEXT NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL, updatedAt TEXT NOT NULL, createdAt TEXT NOT NULL, reason TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS mission_backups_world ON missionBackups(worldId,id);
    CREATE INDEX IF NOT EXISTS relay_packets_world ON relayPackets(worldId,id);
    INSERT OR IGNORE INTO worlds(id,name,state,revision,updatedAt) VALUES ('hosted-world','ShipOS Hosted World','{}',0,datetime('now'));
  `)
  if (!db.prepare('PRAGMA table_info(sessions)').all().some(column => column.name === 'wpSessionHash')) db.exec("ALTER TABLE sessions ADD COLUMN wpSessionHash TEXT NOT NULL DEFAULT ''")
  if (!db.prepare('PRAGMA table_info(sessions)').all().some(column => column.name === 'wpCredentialHash')) db.exec("ALTER TABLE sessions ADD COLUMN wpCredentialHash TEXT NOT NULL DEFAULT ''")
  // Telemetry keys issued before this feature remain telemetry-only until the owner opts in.
  if (!db.prepare('PRAGMA table_info(relayDevices)').all().some(column => column.name === 'missionWorldId')) db.exec('ALTER TABLE relayDevices ADD COLUMN missionWorldId TEXT DEFAULT NULL')
  const navigation = createNavigationStore(db, 'hosted')
  const beds = createBedStore(db)
  const fleetStore = createFleetStore(db)
  const surfaceStore = createSurfaceStore(db)
  if (!db.prepare('SELECT 1 FROM fleet_observations LIMIT 1').get()) for (const row of db.prepare('SELECT packet FROM relayPackets ORDER BY id').all()) fleetStore.observe(JSON.parse(row.packet))
  const activeMissionWorld = () => {
    const observed = latestTelemetryRow()
    return observed && db.prepare('SELECT worldId FROM missionSyncWorlds WHERE worldId=?').get(observed.worldId) ? observed.worldId : 'hosted-world'
  }
  const worldState = (worldId = activeMissionWorld()) => {
    const row = db.prepare('SELECT * FROM worlds WHERE id=?').get(worldId)
    if (!row) throw fail(409, 'This mission world has not been authorized for synchronization.')
    return { worldId: row.id, name: row.name, state: JSON.parse(row.state), revision: row.revision, updatedAt: row.updatedAt }
  }
  const backupMissionState = (current, reason) => {
    db.prepare('INSERT INTO missionBackups(worldId,name,state,revision,updatedAt,createdAt,reason) VALUES (?,?,?,?,?,?,?)').run(current.worldId, current.name, JSON.stringify(current.state), current.revision, current.updatedAt, new Date().toISOString(), reason)
    db.prepare('DELETE FROM missionBackups WHERE worldId=? AND id NOT IN (SELECT id FROM missionBackups WHERE worldId=? ORDER BY id DESC LIMIT 30)').run(current.worldId, current.worldId)
  }
  const updateState = (body, { worldId = activeMissionWorld(), backupReason = null } = {}) => {
    if (body.worldId !== worldId) throw fail(409, 'The mission world changed. Reload before editing.')
    validateState(body.state)
    db.exec('BEGIN IMMEDIATE')
    try {
      const current = worldState(worldId)
      if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision !== current.revision) throw fail(409, 'Another console changed ShipOS. Reload before editing again.')
      validateCovenantBerthChanges(body.state, current.state)
      if (backupReason) backupMissionState(current, backupReason)
      const updatedAt = new Date().toISOString()
      const result = db.prepare('UPDATE worlds SET state=?,revision=revision+1,updatedAt=? WHERE id=? AND revision=?').run(JSON.stringify(body.state), updatedAt, worldId, current.revision)
      if (!result.changes) throw fail(409, 'ShipOS changed while this request was saving.')
      db.exec('COMMIT')
      return worldState(worldId)
    } catch (error) { db.exec('ROLLBACK'); throw error }
  }
  const authenticate = async req => {
    const raw = cookieValue(req, 'shipos_hosted')
    if (!raw) return null
    const row = db.prepare('SELECT wpUserId,wpSessionHash,wpCredentialHash FROM sessions WHERE tokenHash=? AND expires>?').get(digest(raw), Date.now())
    if (!row?.wpSessionHash || !row.wpCredentialHash) return null
    const checked = await verifySession(row)
    if (checked?.valid !== true || checked.sub !== row.wpUserId || !['admin', 'viewer'].includes(checked.role)) {
      db.prepare('DELETE FROM sessions WHERE tokenHash=?').run(digest(raw))
      return null
    }
    // Never grant access from display names or the generic WordPress admin role alone.
    const role = checked.role === 'admin' && checked.login === 'echoboard' ? 'admin' : 'viewer'
    return { id: row.wpUserId, displayName: String(checked.name || 'Echoboard member').slice(0, 120), role }
  }
  const latestTelemetryRow = () => db.prepare('SELECT relayId,worldId,stamp,receivedAt,packet FROM relayPackets ORDER BY id DESC LIMIT 1').get()
  const telemetryStatus = () => {
    const row = latestTelemetryRow()
    if (!row) return { connected: false, stamp: null, error: 'Waiting for a configured gaming PC telemetry relay.', stableWorldIdentity: false }
    const fresh = Date.now() - Date.parse(row.receivedAt) < 20_000 && Date.now() - Date.parse(row.stamp) < 30_000
    return {
      connected: fresh,
      stamp: row.stamp,
      receivedAt: row.receivedAt,
      error: fresh ? '' : 'The gaming PC telemetry relay is stale.',
      stableWorldIdentity: row.worldId !== 'unassigned-world',
    }
  }
  const authenticateRelay = req => {
    const match = /^Bearer (shipos_relay_[A-Za-z0-9_-]{43})$/.exec(String(req.headers.authorization || ''))
    if (!match) return null
    return db.prepare('SELECT id,label,lastSeenAt,missionWorldId FROM relayDevices WHERE tokenHash=?').get(digest(match[1])) || null
  }
  const receiveTelemetry = async (req, relay) => {
    if (req.headers['x-shipos-relay'] !== 'telemetry-v1') throw fail(403, 'Missing telemetry relay protection.')
    if (relay.lastSeenAt && Date.now() - Date.parse(relay.lastSeenAt) < 750) throw fail(429, 'Telemetry relay packets are arriving too quickly.')
    const packet = validatePacket(await bodyJson(req, 2_000_000))
    const worldId = packet.worldId || 'unassigned-world'
    const latestForRelay = db.prepare('SELECT stamp,packet FROM relayPackets WHERE relayId=? ORDER BY id DESC LIMIT 1').get(relay.id)
    if (latestForRelay) {
      if (latestForRelay.packet === JSON.stringify(packet)) return { accepted: false, duplicate: true, worldId, stamp: packet.stamp }
      if (Date.parse(packet.stamp) < Date.parse(latestForRelay.stamp)) throw fail(409, 'A newer telemetry packet has already been received.')
    }
    const receivedAt = new Date().toISOString()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('INSERT INTO relayPackets(relayId,worldId,stamp,receivedAt,packet) VALUES (?,?,?,?,?)').run(relay.id, worldId, packet.stamp, receivedAt, JSON.stringify(packet))
      beds.observe(packet)
      fleetStore.observe(packet)
      surfaceStore.observe(packet)
      db.prepare('UPDATE relayDevices SET lastSeenAt=? WHERE id=?').run(receivedAt, relay.id)
      db.prepare('DELETE FROM relayPackets WHERE id NOT IN (SELECT id FROM relayPackets ORDER BY id DESC LIMIT 1000)').run()
      db.prepare('DELETE FROM relayPackets WHERE id IN (SELECT id FROM (SELECT id, SUM(length(packet)) OVER (ORDER BY id DESC) AS bytes FROM relayPackets) WHERE bytes > 32000000)').run()
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
    return { accepted: true, worldId, stamp: packet.stamp, receivedAt }
  }
  const securityHeaders = res => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0')
    res.setHeader('Vary', 'Cookie')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
  }
  const handler = async (req, res) => {
    securityHeaders(res)
    try {
      const requestHost = req.headers.host || ''
      if (requestHost !== allowedHost && !(options.allowHttp && requestHost === `${host}:${server.address()?.port || port}`)) throw fail(403, 'Unrecognized host.')
      const url = new URL(req.url, publicUrl)
      const route = url.pathname
      if (route === '/healthz' && req.method === 'GET') return json(res, 200, { ok: true })
      if (route === '/api/public/surface') {
        if (req.method !== 'GET') throw fail(405, 'Public terrain is read-only.')
        const row = latestTelemetryRow(), scope = row ? 'public-' + digest(row.worldId).slice(0,16) : ''
        const snapshot = surfaceStore.read(row?.worldId || 'unassigned-world', row ? JSON.parse(row.packet) : null)
        const safe = publicSurfaceSnapshot(snapshot, scope)
        if (safe.planet) safe.planet.id = 'public-' + digest(row.worldId + ':' + snapshot.planet.id).slice(0,16)
        return json(res, 200, safe)
      }
      if (route === '/api/public/flight') {
        if (req.method !== 'GET') throw fail(405, 'Public flight data is read-only.')
        const row = latestTelemetryRow()
        // Direct read: a spectator cannot create navigation records or select another world.
        const plan = row ? db.prepare('SELECT plan FROM navigation_plans WHERE worldId=?').get(row.worldId)?.plan : null
        const state = row ? db.prepare('SELECT state FROM worlds WHERE id=?').get(row.worldId)?.state : null
        const aliases = publicFleetAliases(state ? JSON.parse(state) : {}, row?.worldId)
        return json(res, 200, publicFlightSnapshot(row ? JSON.parse(row.packet) : null, plan ? JSON.parse(plan) : null, row?.receivedAt, Date.now(), aliases))
      }
      if (route === '/auth/start' && req.method === 'GET') {
        const state = token()
        const destination = new URL(wpSsoUrl)
        destination.searchParams.set('state', state)
        return redirect(res, destination.toString(), { 'Set-Cookie': stateCookie(state) })
      }
      if (route === '/auth/callback' && req.method === 'GET') {
        const expectedState = cookieValue(req, 'shipos_sso_state')
        const payload = verifyAssertion(url.searchParams.get('assertion'), sharedSecret)
        const now = Math.floor(Date.now() / 1000)
        if (!expectedState || payload.state !== expectedState || !/^[A-Za-z0-9_-]{20,128}$/.test(String(payload.jti || '')) || !Number.isInteger(payload.iat) || !Number.isInteger(payload.exp) || payload.iat > now + 30 || payload.exp < now || payload.exp > now + 120) throw fail(401, 'Expired or mismatched WordPress sign-in.')
        if (!['viewer', 'admin'].includes(payload.role) || !/^\d{1,20}$/.test(String(payload.sub || ''))) throw fail(401, 'Invalid WordPress role assertion.')
        if (payload.iss !== mainSite || payload.aud !== 'shipos' || !/^[a-f0-9]{64}$/.test(String(payload.sid || '')) || !/^[a-f0-9]{64}$/.test(String(payload.credential || ''))) throw fail(401, 'Invalid WordPress session binding.')
        db.exec('BEGIN IMMEDIATE')
        try {
          db.prepare('DELETE FROM usedAssertions WHERE expires<?').run(Date.now())
          db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now())
          db.prepare('INSERT INTO usedAssertions(jti,expires) VALUES (?,?)').run(payload.jti, payload.exp * 1000)
          const raw = token(); const expires = Date.now() + 12 * 60 * 60 * 1000
          db.prepare('INSERT INTO sessions(tokenHash,wpUserId,displayName,role,expires,wpSessionHash,wpCredentialHash) VALUES (?,?,?,?,?,?,?)').run(digest(raw), String(payload.sub), String(payload.name || 'Echoboard member').slice(0, 120), payload.role, expires, payload.sid, payload.credential)
          db.exec('COMMIT')
          return redirect(res, '/', { 'Set-Cookie': [sessionCookie(raw), stateCookie('', 0)] })
        } catch (error) { db.exec('ROLLBACK'); if (String(error.message).includes('UNIQUE')) throw fail(401, 'This WordPress sign-in was already used.'); throw error }
      }
      if (route === '/auth/logout' && req.method === 'GET') {
        const raw = cookieValue(req, 'shipos_hosted'); if (raw) db.prepare('DELETE FROM sessions WHERE tokenHash=?').run(digest(raw))
        return redirect(res, mainSite, { 'Set-Cookie': sessionCookie('', 0) })
      }
      if (route === '/api/relay/telemetry' && req.method === 'POST') {
        const relay = authenticateRelay(req)
        if (!relay) throw fail(401, 'A valid ShipOS telemetry relay key is required.')
        return json(res, 202, await receiveTelemetry(req, relay))
      }
      if (route === '/api/relay/navigation' && req.method === 'POST') {
        const relay = authenticateRelay(req)
        if (!relay) throw fail(401, 'A valid ShipOS relay key is required.')
        if (req.headers['x-shipos-relay'] !== 'navigation-v1') throw fail(403, 'Missing navigation relay protection.')
        const body = await bodyJson(req, 4096)
        const observed = db.prepare('SELECT worldId FROM relayPackets WHERE relayId=? ORDER BY id DESC LIMIT 1').get(relay.id)
        if (!observed || body.worldId !== observed.worldId) throw fail(403, 'Navigation is limited to the world currently broadcast by this relay.')
        return json(res, 200, Object.hasOwn(body, 'plan') ? navigation.write(body) : navigation.read(body.worldId))
      }
      if (route === '/api/relay/state' && req.method === 'POST') {
        if (!authenticateRelay(req)) throw fail(401, 'A valid ShipOS relay key is required.')
        if (req.headers['x-shipos-relay'] !== 'mission-state-v1') throw fail(403, 'Missing mission synchronization protection.')
        const body = await bodyJson(req)
        // A body may arrive slowly. A revoke while it was streaming takes
        // effect before either private reads or writes, not on the next call.
        const relay = authenticateRelay(req)
        if (!relay) throw fail(401, 'This ShipOS relay key was revoked while receiving the request.')
        const observed = db.prepare('SELECT worldId FROM relayPackets WHERE relayId=? ORDER BY id DESC LIMIT 1').get(relay.id)
        if (!relay.missionWorldId || body.worldId !== relay.missionWorldId || body.worldId !== observed?.worldId) throw fail(403, 'Private mission access must be granted by the echoboard owner for this relay and its currently broadcast world.')
        let current = worldState(body.worldId)
        if (Object.hasOwn(body, 'state')) {
          if (!isObject(body.state) || Object.keys(missionRecords(body.state)).length !== Object.keys(body.state).length) throw fail(400, 'Only synchronizable mission records may be sent through this relay.')
          current = updateState({ ...body, state: applyMissionRecords(current.state, body.state) }, { worldId: body.worldId, backupReason: `relay:${relay.id}` })
        } else if (Object.hasOwn(body, 'expectedRevision')) throw fail(400, 'A mission write must include state.')
        return json(res, 200, { ...current, state: missionRecords(current.state) })
      }
      const publicAsset = publicFlightAsset(route)
      const user = publicAsset ? null : await authenticate(req)
      if (route.startsWith('/api/')) {
        if (!user) throw fail(401, 'A WordPress session is required.')
        if (route !== '/api/session' && user.role !== 'admin') throw fail(403, 'Only the echoboard account can access private ShipOS data. The public flight view is available at /.')
        const write = !['GET', 'HEAD'].includes(req.method)
        if (req.headers.origin && req.headers.origin !== publicUrl.origin) throw fail(403, 'Cross-origin requests are not allowed.')
        if (write && req.headers['x-shipos-client'] !== 'local-beta') throw fail(403, 'Missing request protection.')
        if (write && user.role !== 'admin') throw fail(403, 'ShipOS is read-only for this WordPress account.')
        if (route.startsWith('/api/admin/') && user.role !== 'admin') throw fail(403, 'WordPress administrator access is required.')
        if (route === '/api/session' && req.method === 'GET') return json(res, 200, { role: user.role, displayName: user.displayName, worldId: user.role === 'admin' ? activeMissionWorld() : 'hosted-world', beta: '0.2' })
        if (route === '/api/state' && req.method === 'GET') return json(res, 200, worldState())
        if (route === '/api/quarters/beds' && req.method === 'GET') {
          const worldId = url.searchParams.get('worldId')
          if (worldId !== latestTelemetryRow()?.worldId) throw fail(409, 'The broadcast world changed. Wait for its telemetry before opening quarters.')
          return json(res, 200, beds.read(worldId))
        }
        if (route === '/api/state' && req.method === 'PUT') return json(res, 200, updateState(await bodyJson(req)))
        if (route === '/api/navigation' && ['GET', 'PUT'].includes(req.method)) {
          const body = req.method === 'PUT' ? await bodyJson(req, 4096) : { worldId: url.searchParams.get('worldId') }
          if (body.worldId !== latestTelemetryRow()?.worldId) throw fail(409, 'The broadcast world changed. Wait for its telemetry before plotting.')
          const value = req.method === 'PUT' ? navigation.write(body) : navigation.read(body.worldId)
          return json(res, 200, { ...value, canEdit: user.role === 'admin' })
        }
        if (route === '/api/status' && req.method === 'GET') {
          const latestRow = latestTelemetryRow()
          const latestPacket = latestRow ? JSON.parse(latestRow.packet) : null
          const missionWorldId = activeMissionWorld()
          return json(res, 200, { version: '0.2.0-beta.24', mode: 'Hosted WordPress access', worldId: latestRow?.worldId || 'hosted-world', worldName: latestPacket?.worldName || worldState().name, telemetry: telemetryStatus(), missionSync: { enabled: missionWorldId !== 'hosted-world', worldId: missionWorldId, legacyAvailable: Object.keys(worldState('hosted-world').state).length > 0 }, sharing: { enabled: false, url: null, address: null }, ai: { enabled: false, model: '' }, database: 'SQLite' })
        }
        if (route === '/api/telemetry/latest' && req.method === 'GET') {
          const row = latestTelemetryRow()
          if (!row) throw fail(503, 'Waiting for the gaming PC telemetry relay.')
          return json(res, 200, JSON.parse(row.packet))
        }
        if (route === '/api/fleet' && req.method === 'GET') {
          const worldId = url.searchParams.get('worldId'), row = latestTelemetryRow()
          if (worldId !== row?.worldId) throw fail(409, 'The broadcast world changed. Reload the fleet register.')
          return json(res, 200, fleetStore.read(worldId, JSON.parse(row.packet)))
        }
        if (route === '/api/telemetry/history' && req.method === 'GET') {
          const row = latestTelemetryRow()
          if (!row) return json(res, 200, [])
          return json(res, 200, db.prepare('SELECT packet FROM relayPackets WHERE worldId=? ORDER BY id DESC LIMIT 1000').all(row.worldId).map(item => JSON.parse(item.packet)))
        }
        if (route === '/api/surface' && req.method === 'GET') {
          const row = latestTelemetryRow()
          if (!row || url.searchParams.get('worldId') !== row.worldId) throw fail(409, 'The surface survey world changed. Reload this view.')
          return json(res, 200, surfaceStore.read(row.worldId, JSON.parse(row.packet)))
        }
        if (route === '/api/ai/models' && req.method === 'GET') return json(res, 200, [])
        if (route === '/api/ai/brief' && req.method === 'POST') throw fail(503, 'Hosted AI is not enabled.')
        if (route === '/api/admin/backup' && req.method === 'GET') return json(res, 200, { format: 'shipos-hosted-backup-v1', ...worldState() }, { 'Content-Disposition': 'attachment; filename="ShipOS-hosted-backup.json"' })
        if (route === '/api/admin/mission-sync/legacy-backup' && req.method === 'GET') return json(res, 200, { format: 'shipos-hosted-backup-v1', ...worldState('hosted-world') }, { 'Content-Disposition': 'attachment; filename="ShipOS-legacy-hosted-backup.json"' })
        if (route === '/api/admin/restore' && req.method === 'POST') {
          const body = await bodyJson(req)
          if (body.backup?.format !== 'shipos-hosted-backup-v1') throw fail(400, 'Not a ShipOS hosted backup.')
          if (body.backup.worldId !== body.worldId) throw fail(409, 'This backup belongs to a different mission world; it cannot replace this world.')
          return json(res, 200, updateState({ worldId: body.worldId, expectedRevision: body.expectedRevision, state: body.backup.state }, { backupReason: 'owner-restore' }))
        }
        if (route === '/api/admin/relay-devices' && req.method === 'GET') {
          const devices = db.prepare('SELECT id,label,createdAt,lastSeenAt,missionWorldId FROM relayDevices ORDER BY createdAt DESC').all().map(device => {
            const observed = db.prepare('SELECT worldId,packet FROM relayPackets WHERE relayId=? ORDER BY id DESC LIMIT 1').get(device.id)
            return { ...device, observedWorldId: observed?.worldId || null, observedWorldName: observed ? JSON.parse(observed.packet).worldName || observed.worldId : null }
          })
          return json(res, 200, devices)
        }
        if (route === '/api/admin/relay-devices' && req.method === 'POST') {
          const body = await bodyJson(req)
          // Grant/revoke requests can also have slow bodies; verify ownership
          // again before changing a device's access to private world records.
          const currentOwner = await authenticate(req)
          if (!currentOwner) throw fail(401, 'A current WordPress owner session is required.')
          if (currentOwner.role !== 'admin') throw fail(403, 'Only the echoboard owner can manage relay access.')
          if (body.revoke) {
            db.prepare('DELETE FROM relayDevices WHERE id=?').run(String(body.id || ''))
            return json(res, 200, { ok: true })
          }
          if (Object.hasOwn(body, 'missionSync')) {
            if (typeof body.missionSync !== 'boolean') throw fail(400, 'missionSync must be true or false.')
            const device = db.prepare('SELECT id,missionWorldId FROM relayDevices WHERE id=?').get(String(body.id || ''))
            if (!device) throw fail(404, 'This relay device no longer exists.')
            if (!body.missionSync) {
              db.prepare('UPDATE relayDevices SET missionWorldId=NULL WHERE id=?').run(device.id)
              return json(res, 200, { id: device.id, missionWorldId: null })
            }
            const observed = db.prepare('SELECT worldId,packet FROM relayPackets WHERE relayId=? ORDER BY id DESC LIMIT 1').get(device.id)
            if (!observed || !/^[a-zA-Z0-9_-]{8,80}$/.test(String(body.worldId || '')) || ['unassigned-world', 'hosted-world'].includes(body.worldId) || body.worldId !== observed.worldId) throw fail(409, 'Wait for this relay to broadcast the selected stable game world before granting private mission access.')
            if (device.missionWorldId && device.missionWorldId !== body.worldId) throw fail(409, 'Revoke this relay’s current mission grant before authorizing a different world.')
            const now = new Date().toISOString()
            db.exec('BEGIN IMMEDIATE')
            try {
              db.prepare("INSERT OR IGNORE INTO worlds(id,name,state,revision,updatedAt) VALUES (?,?,'{}',0,?)").run(observed.worldId, JSON.parse(observed.packet).worldName || observed.worldId, now)
              db.prepare('INSERT OR IGNORE INTO missionSyncWorlds(worldId,enabledAt) VALUES (?,?)').run(observed.worldId, now)
              db.prepare('UPDATE relayDevices SET missionWorldId=? WHERE id=?').run(observed.worldId, device.id)
              db.exec('COMMIT')
            } catch (error) { db.exec('ROLLBACK'); throw error }
            return json(res, 200, { id: device.id, missionWorldId: observed.worldId })
          }
          const label = String(body.label || '').trim()
          if (!label || label.length > 80) throw fail(400, 'Give this gaming PC a label of 1 to 80 characters.')
          const raw = `shipos_relay_${token()}`
          const id = `relay-${token().slice(0, 16)}`
          const createdAt = new Date().toISOString()
          db.prepare('INSERT INTO relayDevices(id,tokenHash,label,createdBy,createdAt,lastSeenAt) VALUES (?,?,?,?,?,NULL)').run(id, digest(raw), label, currentOwner.id, createdAt)
          return json(res, 201, { id, label, createdAt, token: raw })
        }
        throw fail(404, 'No such hosted API.')
      }
      if (!publicAsset && !user) return redirect(res, '/auth/start')
      if (!publicAsset && user?.role !== 'admin') throw fail(403, 'Only the echoboard account can access private ShipOS resources.')
      if (!['GET', 'HEAD'].includes(req.method)) throw fail(405, 'Read-only resource.')
      let filename = path.resolve(staticDir, '.' + decodeURIComponent(route))
      if (!filename.startsWith(path.resolve(staticDir) + path.sep) && filename !== path.resolve(staticDir)) throw fail(403, 'Invalid path.')
      if (route === '/' || (!path.extname(route) && !existsSync(filename))) filename = path.join(staticDir, 'index.html')
      if (!existsSync(filename) || !statSync(filename).isFile()) throw fail(404, 'Resource not found. Build the hosted bundle first.')
      if (!realpathSync(filename).startsWith(realpathSync(staticDir) + path.sep)) throw fail(403, 'Invalid resource path.')
      const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' }[path.extname(filename)] || 'application/octet-stream'
      const archive = path.extname(filename) === '.zip'
      const installer = path.extname(filename) === '.exe'
      // Keep the checksummed release readme byte-for-byte intact through HTML-rewriting CDNs.
      const releaseReadme = filename === path.resolve(staticDir, 'shipos/downloads/README-FIRST.html')
      res.writeHead(200, { 'Content-Type': archive ? 'application/zip' : installer ? 'application/vnd.microsoft.portable-executable' : releaseReadme ? 'application/octet-stream' : mime, 'Content-Length': statSync(filename).size, ...(archive || installer || releaseReadme ? { 'Content-Disposition': `attachment; filename="${path.basename(filename)}"` } : {}) })
      res.end(req.method === 'HEAD' ? undefined : await readFile(filename))
    } catch (error) {
      if (!res.headersSent) json(res, error.status || 500, { error: error.status ? error.message : 'Hosted ShipOS service error.' })
      if (!error.status) console.error(error)
    }
  }
  const server = http.createServer(handler)
  server.requestTimeout = 15000
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve) })
  const close = async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); db.close() }
  return { url: `${options.allowHttp ? 'http' : 'https'}://${allowedHost}`, port: server.address().port, close }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = await createHostedShipOsServer()
  console.log(`ShipOS hosted service listening on ${process.env.SHIPOS_HOST || '127.0.0.1'}:${app.port}`)
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void app.close().then(() => process.exit(0)))
}
