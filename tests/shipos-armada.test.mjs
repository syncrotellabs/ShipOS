import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm, readFile, writeFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { createShipOsServer, validateState } from '../runtime/server.mjs'
import { createFleetStore, validateArmadaState } from '../runtime/armada.mjs'
import { technicalChatText, missionCommsContext } from '../runtime/comms.mjs'
import { armadaDistance, armadaEta, armadaRecord, armadaRelativeMotion, fleetIsLive, putArmadaRecord } from '../src/armada.ts'
import { focusedTelemetry } from '../src/fleet.ts'
import { missionRecords } from '../runtime/mission-sync.mjs'
import { runGameBridge, parseEnvelope } from '../runtime/game-bridge.mjs'

const worldId = 'a'.repeat(32), sessionId = 'b'.repeat(32)
const grid = (id = 'se-42', extra = {}) => ({ id, name: '[ShipOS] Shuttle', ship: '[ShipOS] Shuttle', kind: 'ship', tag: '[ShipOS]', relationship: 'owned', x: 10, y: 20, z: 30, speed: 7, batteryPercent: 42, ...extra })
const packet = (fleet = [grid()], extra = {}) => ({ source: 'local-mod', worldId, sessionId, stamp: new Date().toISOString(), x: 1, y: 2, z: 3, speed: 90, batteryPercent: 99, fleetTag: '[ShipOS]', fleet, ...extra })
const record = (id = 'se-42', extra = {}) => ({ id, worldId, callsign: 'Kestrel', role: 'shuttle', taskGroup: 'Rescue', captainId: '', contactIds: [], mission: 'Deliver medical supplies to Harbor Nine.', color: '#aabbcc', ...extra })
const course = (name = 'Harbor Nine') => ({ cruiseSpeed: 100, updatedAt: new Date().toISOString(), waypoints: [{ id: 'gps-nine', name, x: 1000, y: 20, z: 30 }] })

test('collector leaves an unread reply intact and acknowledges only after the game consumes it', async t => {
  const storageDir = await mkdtemp(path.join(tmpdir(), 'shipos-armada-collector-'))
  t.after(() => rm(storageDir, { recursive: true, force: true }))
  const filename = path.join(storageDir, 'ShipOSLocalTelemetry.chat-reply.txt')
  const controller = new AbortController(), errors = [], bodies = []
  const envelope = id => ({ version: '1', session: sessionId, reply: id, expires: new Date(Date.now() + 60000).toISOString(), message: `TEST ${id}` })
  let iteration = 0
  await runGameBridge({ storageDir, url: 'http://127.0.0.1:5174/api/bridge/exchange', token: 'test-only' }, {
    signal: controller.signal, intervalMs: 1, log: () => {}, error: error => errors.push(error),
    fetch: async (_url, options) => {
      iteration++
      bodies.push(JSON.parse(options.body))
      if (iteration === 4) controller.abort()
      return new Response(JSON.stringify({ reply: envelope(iteration <= 2 ? 'first' : 'second') }))
    },
    status: async () => {
      if (iteration === 2) {
        assert.equal(parseEnvelope(await readFile(filename, 'utf8')).reply, 'first')
        await unlink(filename) // Disposable fixture simulates the game consuming the slot.
      }
    },
  })
  assert.deepEqual(errors, [])
  assert.equal(bodies[1].ackReplyId, undefined)
  assert.equal(bodies[2].ackReplyId, 'first')
  assert.equal(bodies[3].ackReplyId, undefined)
  assert.equal(parseEnvelope(await readFile(filename, 'utf8')).reply, 'second')
})

async function fixture(t, options = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'shipos-armada-'))
  const app = await createShipOsServer({ port: 0, dataDir, watchFile: '', ...options })
  const cookie = (await fetch(app.url + '/api/session')).headers.get('set-cookie').split(';')[0]
  const request = (url, body, method = 'POST') => fetch(app.url + url, { headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' }, ...(body === undefined ? {} : { method, body: JSON.stringify(body) }) })
  t.after(async () => { await app.close(); assert.ok(path.basename(dataDir).startsWith('shipos-armada-')); await rm(dataDir, { recursive: true, force: true }) })
  return { app, request, dataDir }
}

test('armada courses are independent per stable grid and world, preserving other vessel records', () => {
  const state = { vessels: [record(), record('se-43', { course: course('Elsewhere') }), record('se-42', { worldId: 'other-world' })] }
  const before = structuredClone(state)
  const next = putArmadaRecord(state, { ...state.vessels[0], course: course() })
  assert.equal(next.vessels[0].course.waypoints[0].name, 'Harbor Nine')
  assert.deepEqual(next.vessels.slice(1), state.vessels.slice(1))
  assert.deepEqual(state, before)
  assert.equal(armadaRecord(next, worldId, grid('se-44')).course, undefined)
  assert.deepEqual(missionRecords({ 'shipos-armada': next })['shipos-armada'], next)
  validateState({ 'shipos-armada': next })
})

test('armada semantic validation rejects duplicates, malformed positions, bad speed and oversized courses', () => {
  assert.throws(() => validateArmadaState({ vessels: [record(), record()] }))
  for (const patch of [{ role: 'hostile' }, { color: 'javascript:test' }, { mission: 'x'.repeat(3001) }, { contactIds: ['same', 'same'] }, { id: 'player' }, { course: { ...course(), cruiseSpeed: 0 } }, { course: { ...course(), waypoints: [] } }, { course: { ...course(), waypoints: Array(25).fill(course().waypoints[0]) } }, { course: { ...course(), waypoints: [{ id: 'x', name: 'x', x: 1e13, y: 0, z: 0 }] } }]) {
    assert.throws(() => validateArmadaState({ vessels: [record('se-42', patch)] }), JSON.stringify(patch))
  }
})

test('fleet cache retains separate docked identities, reports absences stale, survives restart and isolates worlds', () => {
  const db = new DatabaseSync(':memory:')
  try {
    const store = createFleetStore(db), first = packet([grid(), grid('se-43', { name: '[ShipOS] Carrier', x: 10, y: 20, z: 30 })])
    store.observe(first)
    assert.equal(store.read(worldId, first).observations.length, 2)
    const absent = packet([])
    store.observe(absent)
    assert.ok(store.read(worldId, absent).observations.every(item => !item.reporting))
    assert.ok(createFleetStore(db).read(worldId, null).observations.every(item => !item.reporting))
    assert.equal(store.read('other-world', first).observations.length, 0)
    assert.equal(fleetIsLive(store.read(worldId, first).observations[0]), true)
    assert.equal(fleetIsLive(store.read(worldId, first).observations[0], Date.now() + 20000), false)
  } finally { db.close() }
})

test('stale fleet focus does not inherit the player timestamp or absent system readings', () => {
  const old = '2026-01-01T00:00:00.000Z'
  const focused = focusedTelemetry(packet(), grid('se-42', { stamp: old, batteryPercent: undefined }))
  assert.equal(focused.stamp, old)
  assert.equal(focused.batteryPercent, undefined)
  assert.equal(focused.speed, 7)
})

test('range, ETA and relative motion use the selected vessel, with unknown vectors kept unknown', () => {
  assert.equal(armadaDistance([{ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }, { x: 3, y: 4, z: 12 }]), 17)
  assert.equal(armadaEta(6000, 100), '1m')
  assert.equal(armadaEta(1000, 0), 'Unknown')
  const a = { ...grid(), x: 0, y: 0, z: 0, velocityX: 10, velocityY: 0, velocityZ: 0 }, b = { ...grid('se-43'), x: 100, y: 0, z: 0, velocityX: 0, velocityY: 0, velocityZ: 0 }
  assert.deepEqual(armadaRelativeMotion(a, b), { distance: 100, relativeSpeed: 10, rangeRate: -10 })
  assert.equal(armadaRelativeMotion(grid(), b).relativeSpeed, null)
})

test('fleet API is authenticated, world bound and non-mutating to mission state', async t => {
  const { app, request } = await fixture(t)
  app.ingest(packet())
  assert.equal((await fetch(`${app.url}/api/fleet?worldId=${worldId}`)).status, 401)
  assert.equal((await request('/api/fleet?worldId=other-world')).status, 409)
  const current = await (await request(`/api/fleet?worldId=${worldId}`)).json()
  assert.equal(current.observations[0].grid.id, 'se-42')
  assert.deepEqual((await (await request('/api/state')).json()).state, {})
})

test('technical reply formatter is short and selected mission context excludes other worlds', () => {
  assert.equal(technicalChatText('H₂=42%\nSPD=7 m/s'), 'H₂=42% SPD=7 m/s')
  assert.ok(technicalChatText('Long response '.repeat(100)).length <= 280)
  const context = missionCommsContext({ 'shipos-armada': { vessels: [record(), record('se-43', { worldId: 'other-world', mission: 'PRIVATE OTHER WORLD' })] } }, worldId, 'se-42')
  assert.match(context.vessel.mission, /medical supplies/)
  assert.doesNotMatch(JSON.stringify(context), /PRIVATE OTHER WORLD/)
})

test('console sends are idempotent and cannot overwrite the game inbox; session changes expire queued messages', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'shipos-armada-chat-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const chatReplyFile = path.join(dir, 'reply.txt')
  const { app, request } = await fixture(t, { chatReplyFile })
  app.ingest(packet())
  const body = { id: `console-${randomUUID()}`, worldId, sessionId, recipientId: 'se-42', message: 'Proceed to planned waypoint.' }
  assert.equal((await request('/api/admin/comms/send', body)).status, 409)
  await request('/api/admin/game-chat', { enabled: true, proactiveMinutes: 0 })
  assert.equal((await request('/api/admin/comms/send', body)).status, 202)
  const original = await readFile(chatReplyFile, 'utf8')
  assert.match(Buffer.from(/message=(.*)/.exec(original)[1], 'base64').toString(), /TO \[ShipOS\] Shuttle \| Proceed/)
  assert.equal((await request('/api/admin/comms/send', body)).status, 200)
  assert.equal((await request('/api/admin/comms/send', { ...body, message: 'Changed' })).status, 409)
  const queued = { ...body, id: `console-${randomUUID()}`, message: 'Second message' }
  assert.equal((await (await request('/api/admin/comms/send', queued)).json()).status, 'queued')
  assert.equal(await readFile(chatReplyFile, 'utf8'), original)
  app.ingest(packet([], { sessionId: 'c'.repeat(32) }))
  const log = await (await request('/api/admin/comms')).json()
  assert.equal(log.messages.find(item => item.id === queued.id).status, 'expired')
  assert.equal((await request('/api/admin/comms/send', { ...body, id: `console-${randomUUID()}` })).status, 409)
})

test('communications AI receives selected vessel telemetry and mission, drafts without sending, and rejects vanished recipients', async t => {
  let sent
  const { app, request } = await fixture(t, { aiFetch: async (_url, options) => { sent = JSON.parse(options.body); return new Response(JSON.stringify({ choices: [{ message: { content: 'KESTREL | SPD=7 m/s | Mission: medical supplies.' } }] })) } })
  app.ingest(packet())
  await request('/api/admin/ai', { enabled: true, host: '127.0.0.1', model: 'test' })
  const state = await (await request('/api/state')).json()
  assert.equal((await request('/api/state', { worldId, expectedRevision: state.revision, state: { 'shipos-armada': { vessels: [record()] } } }, 'PUT')).status, 200)
  const body = { worldId, sessionId, recipientId: 'se-42', message: 'Discuss the current mission.', history: [] }
  const result = await request('/api/admin/comms/ai', body)
  assert.equal(result.status, 200)
  assert.match(sent.messages[0].content, /No greeting/)
  assert.match(sent.messages[1].content, /"batteryPercent":42/)
  assert.doesNotMatch(sent.messages[1].content, /"batteryPercent":99/)
  assert.match(sent.messages[1].content, /Deliver medical supplies/)
  assert.equal((await (await request('/api/admin/comms')).json()).messages.length, 0)
  app.ingest(packet([]))
  assert.equal((await request('/api/admin/comms/ai', body)).status, 409)
})

test('AI result is rejected if game session changes during generation', async t => {
  let finish, started
  const generating = new Promise(resolve => { started = resolve })
  const response = new Promise(resolve => { finish = resolve })
  const { app, request } = await fixture(t, { aiFetch: async () => { started(); return response } })
  app.ingest(packet())
  await request('/api/admin/ai', { enabled: true, host: '127.0.0.1', model: 'test' })
  const pending = request('/api/admin/comms/ai', { worldId, sessionId, message: 'Status', history: [] })
  await generating
  app.ingest(packet([], { sessionId: 'd'.repeat(32) }))
  finish(new Response(JSON.stringify({ choices: [{ message: { content: 'Old-session answer' } }] })))
  assert.equal((await pending).status, 409)
})

test('in-game hail selects a tagged ship and uses bounded technical replies', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'shipos-armada-hail-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const chatRequestFile = path.join(dir, 'request.txt'), chatReplyFile = path.join(dir, 'reply.txt')
  let prompt
  const { app, request } = await fixture(t, { chatRequestFile, chatReplyFile, aiFetch: async (_url, options) => { prompt = JSON.parse(options.body); return new Response(JSON.stringify({ choices: [{ message: { content: 'STATUS | '.repeat(100) } }] })) } })
  app.ingest(packet())
  await request('/api/admin/ai', { enabled: true, host: '127.0.0.1', model: 'test' })
  await request('/api/admin/game-chat', { enabled: true })
  const fields = { version: '1', world: worldId, session: sessionId, request: `shipos-chat-${sessionId}-1`, stamp: new Date().toISOString(), player: Buffer.from('Commander').toString('base64'), message: Buffer.from('hail se-42 status').toString('base64') }
  await writeFile(chatRequestFile, Object.entries(fields).map(([key, val]) => `${key}=${val}`).join('\n'))
  assert.equal(await app.processGameChat(), true)
  assert.match(prompt.messages[1].content, /Speed: 7 m\/s/)
  assert.doesNotMatch(prompt.messages[1].content, /Speed: 90 m\/s/)
  const reply = await readFile(chatReplyFile, 'utf8')
  assert.ok(Buffer.from(/message=(.*)/.exec(reply)[1], 'base64').toString().length <= 280)
})
