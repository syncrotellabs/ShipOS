import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import http from 'node:http'
import { createHostedShipOsServer, signWordPressAssertion } from '../hosted/server.mjs'
import { createCovenantState } from '../src/covenant.ts'

const worldId = 'mission-world-alpha'
const otherWorld = 'mission-world-bravo'
const secret = 'hosted-mission-sync-test-secret-at-least-32-chars'
const mission = title => ({ title, goal: 'Private voyage', startedAt: '2026-12-17T00:00:00Z' })
const packet = (id = worldId) => ({ worldId: id, worldName: `System ${id}`, sessionId: 'mission-session', stamp: new Date().toISOString(), sequence: 1, x: 1, y: 2, z: 3, contacts: [] })
const cookiePart = value => value.split(';', 1)[0]

async function fixture(t, { oldRelay = false } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'shipos-mission-hosted-'))
  const dataDir = path.join(root, 'data')
  await mkdir(dataDir)
  const dbFile = path.join(dataDir, 'shipos-hosted.sqlite')
  const oldToken = `shipos_relay_${'a'.repeat(43)}`
  if (oldRelay) {
    const previous = new DatabaseSync(dbFile)
    previous.exec('CREATE TABLE relayDevices(id TEXT PRIMARY KEY, tokenHash TEXT UNIQUE NOT NULL, label TEXT NOT NULL, createdBy TEXT NOT NULL, createdAt TEXT NOT NULL, lastSeenAt TEXT)')
    previous.prepare('INSERT INTO relayDevices VALUES (?,?,?,?,?,NULL)').run('old-device', createHash('sha256').update(oldToken).digest('hex'), 'Existing telemetry relay', '1', new Date().toISOString())
    previous.close()
  }
  let ownerLogin = 'echoboard'
  const app = await createHostedShipOsServer({ dataDir, port: 0, publicUrl: 'http://127.0.0.1:0', allowHttp: true, sharedSecret: secret, verifySession: async row => ({ valid: true, sub: row.wpUserId, login: row.wpUserId === '1' ? ownerLogin : 'member', role: row.wpUserId === '1' ? 'admin' : 'viewer', name: 'Test account' }) })
  const base = `http://127.0.0.1:${app.port}`
  const db = new DatabaseSync(dbFile)
  t.after(async () => { db.close(); await app.close(); await rm(root, { recursive: true, force: true }) })
  const login = async (role = 'admin') => {
    const start = await fetch(base + '/auth/start', { redirect: 'manual' })
    const state = new URL(start.headers.get('location')).searchParams.get('state')
    const now = Math.floor(Date.now() / 1000)
    const assertion = signWordPressAssertion({ sub: role === 'admin' ? '1' : '2', name: 'Test account', sid: 'a'.repeat(64), credential: 'b'.repeat(64), iss: 'https://echoboardhq.com/', aud: 'shipos', role, iat: now, exp: now + 60, jti: randomUUID(), state }, secret)
    const callback = await fetch(`${base}/auth/callback?assertion=${encodeURIComponent(assertion)}`, { headers: { Cookie: cookiePart(start.headers.get('set-cookie')) }, redirect: 'manual' })
    assert.equal(callback.status, 302)
    const cookie = cookiePart(callback.headers.getSetCookie().find(value => value.startsWith('shipos_hosted=')))
    return (route, body, method = 'POST', headers = {}) => fetch(base + route, { headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta', ...headers }, ...(body === undefined ? {} : { method, body: JSON.stringify(body) }) })
  }
  const owner = await login()
  const createRelay = async () => {
    const response = await owner('/api/admin/relay-devices', { label: 'Mission host' })
    assert.equal(response.status, 201)
    return response.json()
  }
  const relayCall = (relay, body, headers = {}) => fetch(base + '/api/relay/state', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${relay.token}`, 'X-ShipOS-Relay': 'mission-state-v1', ...headers }, body: JSON.stringify(body) })
  const broadcast = async (relay, id = worldId) => {
    db.prepare('UPDATE relayDevices SET lastSeenAt=NULL WHERE id=?').run(relay.id)
    const response = await fetch(base + '/api/relay/telemetry', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${relay.token}`, 'X-ShipOS-Relay': 'telemetry-v1' }, body: JSON.stringify(packet(id)) })
    assert.equal(response.status, 202, await response.clone().text())
  }
  const grant = async (relay, id = worldId) => {
    const response = await owner('/api/admin/relay-devices', { id: relay.id, missionSync: true, worldId: id })
    assert.equal(response.status, 200, await response.clone().text())
    return response.json()
  }
  const read = async (request = owner) => {
    const response = await request('/api/state')
    assert.equal(response.status, 200)
    return response.json()
  }
  const save = async (state, current) => {
    current ??= await read()
    const response = await owner('/api/state', { worldId: current.worldId, expectedRevision: current.revision, state }, 'PUT')
    assert.equal(response.status, 200, await response.clone().text())
    return response.json()
  }
  return { app, base, db, owner, login, createRelay, relayCall, broadcast, grant, read, save, setOwnerLogin: value => { ownerLogin = value }, old: { id: 'old-device', token: oldToken } }
}

test('existing telemetry keys acquire no private access until the owner grants an observed stable world', async t => {
  const f = await fixture(t, { oldRelay: true })
  const viewer = await f.login('viewer')
  assert.equal((await f.relayCall(f.old, { worldId })).status, 403)
  assert.equal((await f.owner('/api/admin/relay-devices', { id: f.old.id, missionSync: true, worldId })).status, 409)
  await f.broadcast(f.old)
  let listed = await (await f.owner('/api/admin/relay-devices')).json()
  assert.equal(listed[0].missionWorldId, null)
  assert.equal(listed[0].observedWorldId, worldId)
  assert.equal(listed[0].observedWorldName, `System ${worldId}`)
  assert.equal((await f.read()).worldId, 'hosted-world', 'telemetry alone never changes mission storage')
  assert.equal((await f.relayCall(f.old, { worldId })).status, 403)
  assert.equal((await viewer('/api/admin/relay-devices', { id: f.old.id, missionSync: true, worldId })).status, 403)
  assert.equal((await f.owner('/api/admin/relay-devices', { id: f.old.id, missionSync: true, worldId }, 'POST', { Origin: 'https://other.example' })).status, 403)
  assert.equal((await f.owner('/api/admin/relay-devices', { id: f.old.id, missionSync: true, worldId: otherWorld })).status, 409)
  await f.grant(f.old)
  assert.equal((await f.relayCall(f.old, { worldId })).status, 200)
  listed = await (await f.owner('/api/admin/relay-devices')).json()
  assert.equal(listed[0].missionWorldId, worldId)
  assert.equal('token' in listed[0], false)
  assert.equal('tokenHash' in listed[0], false)
})

test('relay seed and hosted edits share the same world, preserve device fields, and retain legacy data separately', async t => {
  const f = await fixture(t)
  const legacy = await f.save({ 'shipos-mission': mission('Legacy private operation') })
  const relay = await f.createRelay()
  await f.broadcast(relay)
  await f.grant(relay)
  const empty = await f.read()
  assert.equal(empty.worldId, worldId)
  assert.equal(empty.name, `System ${worldId}`)
  assert.deepEqual(empty.state, {})
  const covenant = { ...createCovenantState(), vessel: { id: 'qa-vessel', worldId, name: 'Secret registered ship', captain: 'Private captain', homePort: 'Port Home', services: ['passenger'], available: true, cargoCapacityKg: 5000 }, cruisePlan: { mode: 'range', unit: 'days', minMinutes: 7 * 1440, maxMinutes: 21 * 1440 } }
  const response = await f.relayCall(relay, { worldId, expectedRevision: empty.revision, state: { 'shipos-covenant': covenant, 'shipos-mission': mission('Shared private voyage') } })
  assert.equal(response.status, 200, await response.clone().text())
  const seeded = await response.json()
  assert.deepEqual((await f.read()).state, seeded.state)
  assert.equal((await (await f.owner('/api/session')).json()).worldId, worldId)
  const edited = await f.save({ ...seeded.state, 'shipos-mission': mission('Edited from hosted'), 'shipos-alarm-audio-muted': true })
  const remote = await (await f.relayCall(relay, { worldId })).json()
  assert.equal(remote.state['shipos-mission'].title, 'Edited from hosted')
  assert.equal('shipos-alarm-audio-muted' in remote.state, false)
  const upload = await f.relayCall(relay, { worldId, expectedRevision: edited.revision, state: { ...remote.state, 'shipos-mission': mission('Edited locally') } })
  assert.equal(upload.status, 200)
  assert.equal((await f.read()).state['shipos-alarm-audio-muted'], true)
  const backup = await (await f.owner('/api/admin/backup')).json()
  assert.equal(backup.worldId, worldId)
  const old = await (await f.owner('/api/admin/mission-sync/legacy-backup')).json()
  assert.equal(old.worldId, 'hosted-world')
  assert.deepEqual(old.state, legacy.state)
  assert.equal(old.revision, legacy.revision)
  assert.deepEqual((await (await f.owner('/api/status')).json()).missionSync, { enabled: true, worldId, legacyAvailable: true })
})

test('private mission writes use CAS and reject device fields, malformed values and cross-world access', async t => {
  const f = await fixture(t), relay = await f.createRelay()
  await f.broadcast(relay)
  await f.grant(relay)
  const initial = await f.read()
  const current = await f.save({ 'shipos-mission': mission('Newest') })
  assert.equal((await f.relayCall(relay, { worldId, expectedRevision: initial.revision, state: {} })).status, 409)
  for (const state of [{ 'shipos-invented': 'x' }, { 'shipos-alarm-audio-muted': true }, { 'shipos-ai-model': 'secret-host-model' }, { 'shipos-mission': 'not-a-mission' }, null, []]) {
    assert.equal((await f.relayCall(relay, { worldId, expectedRevision: current.revision, state })).status, 400)
  }
  assert.equal((await f.relayCall(relay, { worldId }, { 'X-ShipOS-Relay': '' })).status, 403)
  assert.equal((await f.relayCall(relay, { worldId }, { Authorization: '' })).status, 401)
  assert.equal((await f.relayCall(relay, { worldId: otherWorld })).status, 403)
  assert.deepEqual(await f.read(), current)
  await f.broadcast(relay, otherWorld)
  assert.equal((await f.relayCall(relay, { worldId })).status, 403, 'old grant is unusable while another world is broadcast')
  assert.equal((await f.relayCall(relay, { worldId: otherWorld })).status, 403, 'grant never follows telemetry automatically')
  assert.equal((await f.owner('/api/admin/relay-devices', { id: relay.id, missionSync: true, worldId: otherWorld })).status, 409, 'revoke required before rebinding')
  assert.equal((await f.owner('/api/state', { worldId, expectedRevision: current.revision, state: {} }, 'PUT')).status, 409)
  const second = await f.createRelay()
  await f.broadcast(second, otherWorld)
  await f.grant(second, otherWorld)
  assert.equal((await f.read()).worldId, otherWorld)
  assert.deepEqual((await f.read()).state, {})
  assert.equal(JSON.parse(f.db.prepare('SELECT state FROM worlds WHERE id=?').get(worldId).state)['shipos-mission'].title, 'Newest')
  const restore = await f.owner('/api/admin/restore', { worldId: otherWorld, expectedRevision: 0, backup: { format: 'shipos-hosted-backup-v1', ...current } })
  assert.equal(restore.status, 409)
})

test('revoking private access preserves hosted records and leaves telemetry working, deleting a key rejects all relay access', async t => {
  const f = await fixture(t), relay = await f.createRelay()
  await f.broadcast(relay)
  await f.grant(relay)
  const saved = await f.save({ 'shipos-mission': mission('Retain me') })
  assert.equal((await f.owner('/api/admin/relay-devices', { id: relay.id, missionSync: false })).status, 200)
  assert.equal((await f.relayCall(relay, { worldId })).status, 403)
  await f.broadcast(relay)
  assert.deepEqual(await f.read(), saved)
  await f.grant(relay)
  assert.deepEqual((await (await f.relayCall(relay, { worldId })).json()).state, saved.state)
  assert.equal((await f.owner('/api/admin/relay-devices', { id: relay.id, revoke: true })).status, 200)
  assert.equal((await f.relayCall(relay, { worldId })).status, 401)
  assert.deepEqual(await f.read(), saved)
})

test('private relay access is rechecked when a key or grant is revoked while its request body is streaming', async t => {
  const f = await fixture(t)
  for (const revokeKey of [false, true]) {
    for (const write of [false, true]) {
      const relay = await f.createRelay()
      await f.broadcast(relay)
      await f.grant(relay)
      const before = await f.read()
      const body = JSON.stringify({ worldId, ...(write ? { expectedRevision: before.revision, state: { 'shipos-mission': mission('Must not save after revocation') } } : {}) })
      let pending
      const response = new Promise((resolve, reject) => {
        pending = http.request(f.base + '/api/relay/state', { method: 'POST', headers: { Authorization: `Bearer ${relay.token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-ShipOS-Relay': 'mission-state-v1' } }, result => {
          const chunks = []
          result.on('data', chunk => chunks.push(chunk))
          result.on('end', () => resolve({ status: result.statusCode, text: Buffer.concat(chunks).toString() }))
          result.on('error', reject)
        })
        pending.on('error', reject)
        pending.setTimeout(3000, () => pending.destroy(Error('Streaming regression request timed out')))
      })
      pending.write(body.slice(0, 8))
      // Leave an incomplete JSON body in flight while the owner revokes access.
      await new Promise(resolve => setTimeout(resolve, 50))
      const revoked = await f.owner('/api/admin/relay-devices', { id: relay.id, ...(revokeKey ? { revoke: true } : { missionSync: false }) })
      assert.equal(revoked.status, 200)
      pending.end(body.slice(8))
      const denied = await response
      assert.equal(denied.status, revokeKey ? 401 : 403, `revoked ${revokeKey ? 'key' : 'grant'} ${write ? 'write' : 'read'}: ${denied.text}`)
      assert.deepEqual(await f.read(), before)
      assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM missionBackups').get().count, 0)
    }
  }
})

test('owner authorization is refreshed after a streamed mission grant before granting access', async t => {
  const f = await fixture(t), relay = await f.createRelay()
  await f.broadcast(relay)
  // Obtain a current owner cookie independently so the grant body can stream.
  const start = await fetch(f.base + '/auth/start', { redirect: 'manual' })
  const state = new URL(start.headers.get('location')).searchParams.get('state')
  const now = Math.floor(Date.now() / 1000)
  const assertion = signWordPressAssertion({ sub: '1', name: 'Owner', sid: 'a'.repeat(64), credential: 'b'.repeat(64), iss: 'https://echoboardhq.com/', aud: 'shipos', role: 'admin', iat: now, exp: now + 60, jti: randomUUID(), state }, secret)
  const callback = await fetch(`${f.base}/auth/callback?assertion=${encodeURIComponent(assertion)}`, { headers: { Cookie: cookiePart(start.headers.get('set-cookie')) }, redirect: 'manual' })
  const cookie = cookiePart(callback.headers.getSetCookie().find(value => value.startsWith('shipos_hosted=')))
  const body = JSON.stringify({ id: relay.id, missionSync: true, worldId })
  let pending
  const response = new Promise((resolve, reject) => {
    pending = http.request(f.base + '/api/admin/relay-devices', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-ShipOS-Client': 'local-beta' } }, result => {
      result.resume()
      result.on('end', () => resolve(result.statusCode))
      result.on('error', reject)
    })
    pending.on('error', reject)
    pending.setTimeout(3000, () => pending.destroy(Error('Streaming grant request timed out')))
  })
  pending.write(body.slice(0, 8))
  await new Promise(resolve => setTimeout(resolve, 50))
  f.setOwnerLogin('no-longer-owner')
  pending.end(body.slice(8))
  assert.equal(await response, 403)
  assert.equal(f.db.prepare('SELECT missionWorldId FROM relayDevices WHERE id=?').get(relay.id).missionWorldId, null)
  assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM missionSyncWorlds').get().count, 0)
})

test('accepted relay writes and owner restores have bounded transactional pre-change backups', async t => {
  const f = await fixture(t), relay = await f.createRelay()
  await f.broadcast(relay)
  await f.grant(relay)
  let current = await f.read()
  for (let index = 0; index < 32; index++) {
    const response = await f.relayCall(relay, { worldId, expectedRevision: current.revision, state: { 'shipos-mission': mission(`Voyage ${index}`) } })
    assert.equal(response.status, 200)
    current = await response.json()
  }
  let backups = f.db.prepare('SELECT * FROM missionBackups WHERE worldId=? ORDER BY id').all(worldId)
  assert.equal(backups.length, 30)
  assert.equal(JSON.parse(backups.at(-1).state)['shipos-mission'].title, 'Voyage 30')
  assert.equal(backups.at(-1).revision, current.revision - 1)
  const newestId = backups.at(-1).id
  assert.equal((await f.relayCall(relay, { worldId, expectedRevision: current.revision - 1, state: {} })).status, 409)
  assert.equal(f.db.prepare('SELECT MAX(id) AS id FROM missionBackups').get().id, newestId)
  const backup = { format: 'shipos-hosted-backup-v1', ...current }
  const changed = await f.save({ 'shipos-mission': mission('Before restore') })
  const response = await f.owner('/api/admin/restore', { worldId, expectedRevision: changed.revision, backup })
  assert.equal(response.status, 200)
  assert.deepEqual((await f.read()).state, current.state)
  backups = f.db.prepare('SELECT * FROM missionBackups WHERE worldId=? ORDER BY id').all(worldId)
  assert.equal(backups.length, 30)
  assert.equal(backups.at(-1).reason, 'owner-restore')
  assert.equal(JSON.parse(backups.at(-1).state)['shipos-mission'].title, 'Before restore')
})

test('private mission records and legacy backups never enter the public flight surface', async t => {
  const f = await fixture(t), relay = await f.createRelay(), viewer = await f.login('viewer')
  await f.save({ 'shipos-mission': mission('SECRET_LEGACY_TITLE') })
  await f.broadcast(relay)
  await f.grant(relay)
  await f.save({ 'shipos-mission': mission('SECRET_SHARED_TITLE') })
  for (const route of ['/api/state', '/api/admin/backup', '/api/admin/mission-sync/legacy-backup', '/api/admin/relay-devices']) {
    assert.equal((await fetch(f.base + route)).status, 401, route)
    assert.equal((await viewer(route)).status, 403, route)
  }
  const publicResponse = await fetch(f.base + '/api/public/flight')
  assert.equal(publicResponse.status, 200)
  assert.doesNotMatch(await publicResponse.text(), /SECRET_|shipos-mission|missionSync|missionWorldId|private voyage/i)
})
