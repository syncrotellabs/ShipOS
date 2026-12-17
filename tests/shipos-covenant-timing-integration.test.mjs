import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createCovenantState, COVENANT_LIMITS } from '../src/covenant.ts'
import { createShipOsServer } from '../runtime/server.mjs'
import { createHostedShipOsServer, signWordPressAssertion } from '../hosted/server.mjs'
import { publicFlightSnapshot } from '../hosted/public-flight.mjs'

const secret = 'disposable-cruise-timing-fixture-secret-1234567890'
const cookiePart = value => value.split(';', 1)[0]
const stop = (id, dwellMinutes) => ({ id, name: `Port ${id}`, x: id === 'A' ? 0 : 1000, y: 0, z: 0, dwellMinutes })

async function fixture(t, kind) {
  const dataDir = await mkdtemp(path.join(tmpdir(), `shipos-cruise-${kind}-`))
  let app
  t.after(async () => { if (app) await app.close(); await rm(dataDir, { recursive: true, force: true }) })
  let base, cookie
  if (kind === 'local') {
    app = await createShipOsServer({ dataDir, port: 0, watchFile: '', networkAddresses: () => [] })
    base = app.url
    const session = await fetch(base + '/api/session')
    assert.equal(session.status, 200)
    cookie = cookiePart(session.headers.get('set-cookie'))
  } else {
    app = await createHostedShipOsServer({ dataDir, port: 0, host: '127.0.0.1', publicUrl: 'http://127.0.0.1:0', allowHttp: true, sharedSecret: secret, verifySession: async row => ({ valid: true, sub: row.wpUserId, name: 'Test owner', login: 'echoboard', role: 'admin' }) })
    base = `http://127.0.0.1:${app.port}`
    const start = await fetch(base + '/auth/start', { redirect: 'manual' })
    assert.equal(start.status, 302)
    const stateCookie = cookiePart(start.headers.get('set-cookie'))
    const state = new URL(start.headers.get('location')).searchParams.get('state')
    const now = Math.floor(Date.now() / 1000)
    const assertion = signWordPressAssertion({ sub: '1', sid: 'a'.repeat(64), credential: 'b'.repeat(64), iss: 'https://echoboardhq.com/', aud: 'shipos', name: 'Test owner', role: 'admin', iat: now, exp: now + 60, jti: 'cruise-fixture-assertion-1234567890', state }, secret)
    const callback = await fetch(`${base}/auth/callback?assertion=${encodeURIComponent(assertion)}`, { headers: { Cookie: stateCookie }, redirect: 'manual' })
    assert.equal(callback.status, 302)
    cookie = cookiePart(callback.headers.getSetCookie().find(value => value.startsWith('shipos_hosted=')))
  }
  const request = (route, body, method = 'PUT') => fetch(base + route, { headers: { Cookie: cookie, ...(body !== undefined ? { 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' } : {}) }, ...(body !== undefined ? { method, body: JSON.stringify(body) } : {}) })
  const read = async () => {
    const response = await request('/api/state')
    assert.equal(response.status, 200)
    return response.json()
  }
  const save = async (current, covenant) => {
    const response = await request('/api/state', { worldId: current.worldId, expectedRevision: current.revision, state: { 'shipos-covenant': covenant } })
    assert.equal(response.status, 200, await response.clone().text())
    const saved = await response.json()
    assert.equal(saved.revision, current.revision + 1)
    assert.deepEqual(saved.state['shipos-covenant'], covenant)
    assert.deepEqual(await read(), saved)
    return saved
  }
  return { dataDir, base, request, read, save }
}

for (const kind of ['local', 'hosted']) {
  test(`${kind} API persists cruise plans before any vessel or stops and backs up flexible long stays`, async t => {
    const api = await fixture(t, kind)
    let current = await api.read()
    const legacy = createCovenantState()
    current = await api.save(current, legacy)
    assert.equal(Object.hasOwn(current.state['shipos-covenant'], 'cruisePlan'), false)
    for (const cruisePlan of [
      { mode: 'open', unit: 'hours' },
      { mode: 'target', unit: 'hours', minMinutes: 90.5 },
      { mode: 'range', unit: 'days', minMinutes: 3 * 1440, maxMinutes: 15 * 1440 },
    ]) {
      current = await api.save(current, { ...legacy, cruisePlan })
      assert.equal(current.state['shipos-covenant'].vessel, null)
      assert.deepEqual(current.state['shipos-covenant'].stops, [])
    }
    const previousRevision = current.revision
    const longStays = { ...current.state['shipos-covenant'], stops: [stop('A', 30 * 1440 + 0.25), stop('B', COVENANT_LIMITS.durationMinutes), stop('C', 0)] }
    current = await api.save(current, longStays)
    const stale = await api.request('/api/state', { worldId: current.worldId, expectedRevision: previousRevision, state: { 'shipos-covenant': legacy } })
    assert.equal(stale.status, 409)
    assert.deepEqual(await api.read(), current)
    const backupResponse = await api.request('/api/admin/backup')
    assert.equal(backupResponse.status, 200)
    const backup = await backupResponse.json()
    assert.equal(backup.format, `shipos-${kind}-backup-v1`)
    assert.deepEqual(backup.state['shipos-covenant'], longStays)

    // Restoring a downloaded backup round-trips the new optional fields, too.
    current = await api.save(current, { ...legacy, cruisePlan: { mode: 'open', unit: 'days' } })
    const restored = await api.request('/api/admin/restore', { worldId: current.worldId, expectedRevision: current.revision, backup }, 'POST')
    assert.equal(restored.status, 200, await restored.clone().text())
    const afterRestore = await api.read()
    assert.equal(afterRestore.revision, current.revision + 1)
    assert.deepEqual(afterRestore.state['shipos-covenant'], longStays)
  })

  test(`${kind} API rejects malformed durations atomically without replacing saved records or backups`, async t => {
    const api = await fixture(t, kind)
    const covenant = { ...createCovenantState(), cruisePlan: { mode: 'target', unit: 'days', minMinutes: 14 * 1440 }, stops: [stop('A', 1.5)] }
    const current = await api.save(await api.read(), covenant)
    const invalid = [
      ...[null, [], {}, { mode: 'deadline', unit: 'days' }, { mode: 'open', unit: 'minutes' }, { mode: 'open', unit: 'days', minMinutes: 60 }, { mode: 'target', unit: 'hours', minMinutes: 0 }, { mode: 'target', unit: 'days', minMinutes: Infinity }, { mode: 'target', unit: 'days', minMinutes: 60, maxMinutes: 120 }, { mode: 'range', unit: 'days', minMinutes: 1440 }, { mode: 'range', unit: 'hours', minMinutes: 120, maxMinutes: 60 }, { mode: 'range', unit: 'days', minMinutes: 60, maxMinutes: COVENANT_LIMITS.durationMinutes + 1 }].map(cruisePlan => ({ ...covenant, cruisePlan })),
      ...[-1, NaN, COVENANT_LIMITS.durationMinutes + 0.25, '60'].map(minutes => ({ ...covenant, stops: [stop('A', minutes)] })),
    ]
    for (const proposed of invalid) {
      const response = await api.request('/api/state', { worldId: current.worldId, expectedRevision: current.revision, state: { 'shipos-covenant': proposed } })
      assert.equal(response.status, 400, JSON.stringify(proposed))
      assert.deepEqual(await api.read(), current, 'A rejected duration must leave the state and revision untouched')
    }
    const backup = await (await api.request('/api/admin/backup')).json()
    assert.deepEqual(backup.state['shipos-covenant'], covenant)
    const restore = await api.request('/api/admin/restore', { worldId: current.worldId, expectedRevision: current.revision, backup: { ...backup, state: { 'shipos-covenant': invalid[0] } } }, 'POST')
    assert.equal(restore.status, 400)
    assert.deepEqual(await api.read(), current)
  })
}

test('cruise timing remains private in both the public projection and the anonymous hosted flight API', async t => {
  const api = await fixture(t, 'hosted')
  const cruisePlan = { mode: 'range', unit: 'days', minMinutes: 4320, maxMinutes: 21600 }
  const covenant = { ...createCovenantState(), cruisePlan, stops: [stop('A', 4320)] }
  const saved = await api.save(await api.read(), covenant)
  const stamp = new Date().toISOString()
  const packet = { worldId: 'cruise-private-world', x: 123, y: 456, z: 789, ship: 'Public ship', stamp, cruisePlan, covenant, private: 'PRIVATE_CRUISE_MARKER' }
  const plan = { destination: { id: 'destination', name: 'Public destination', kind: 'gps', x: 5000, y: 0, z: 0, cruisePlan }, cruiseSpeed: 100, cruisePlan }
  const projected = publicFlightSnapshot(packet, plan, stamp)
  assert.equal(projected.packet.ship, packet.ship)
  assert.equal(projected.course.destination.name, plan.destination.name)
  assert.doesNotMatch(JSON.stringify(projected), /cruisePlan|covenant|minMinutes|maxMinutes|dwellMinutes|PRIVATE_CRUISE_MARKER/)

  const db = new DatabaseSync(path.join(api.dataDir, 'shipos-hosted.sqlite'))
  try {
    db.prepare('INSERT INTO relayPackets(relayId,worldId,stamp,receivedAt,packet) VALUES (?,?,?,?,?)').run('fixture-relay', packet.worldId, stamp, stamp, JSON.stringify(packet))
    db.prepare('INSERT INTO navigation_plans VALUES (?,?,0,?,?)').run(packet.worldId, 'fixture-revision', JSON.stringify(plan), stamp)
  } finally { db.close() }
  const response = await fetch(api.base + '/api/public/flight')
  assert.equal(response.status, 200)
  const publicView = await response.json()
  assert.equal(publicView.packet.x, 123)
  assert.equal(publicView.course.destination.name, 'Public destination')
  assert.doesNotMatch(JSON.stringify(publicView), /cruisePlan|covenant|minMinutes|maxMinutes|dwellMinutes|PRIVATE_CRUISE_MARKER/)
  for (const route of ['/api/state', '/api/admin/backup']) assert.equal((await fetch(api.base + route)).status, 401)
  assert.deepEqual(await api.read(), saved, 'Public reads cannot mutate cruise planning records')
})
