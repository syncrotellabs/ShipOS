import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createBedStore, validateBedScan, validateDetectedBed, validateQuartersState } from '../runtime/quarters.mjs'
import { createShipOsServer, validatePacket } from '../runtime/server.mjs'
import { createHostedShipOsServer, signWordPressAssertion } from '../hosted/server.mjs'

const worldId = 'quarters-world-01'
const otherWorldId = 'quarters-world-02'
const stamp = offset => new Date(Date.now() + (offset ?? -10000)).toISOString()
const bed = (id = 'bed-1', extra = {}) => ({ id, gridId: 'se-101', gridName: 'Test ship', name: 'Bed', definitionId: 'MyObjectBuilder_CryoChamber/LargeBlockBed', x: 10, y: 20, z: -30, functional: true, integrity: 1, ...extra })
const scan = (extra = {}) => ({ version: 1, shipId: 'se-101', shipName: 'Test ship', scannedAt: stamp(), complete: true, beds: [bed()], ...extra })
const packet = (extra = {}) => ({ source: 'local-mod', worldId, worldName: 'Quarters test', sessionId: 'quarters-session', stamp: stamp(), sequence: 1, x: 0, y: 0, z: 0, contacts: [], ...extra })
const section = (extra = {}) => ({ id: 'section-1', worldId, shipId: 'se-101', label: 'Deck One', ...extra })
const assignment = (extra = {}) => ({ worldId, shipId: 'se-101', bed: bed(), label: 'Captain’s bunk', sectionId: 'section-1', owner: { kind: 'crew', id: 'crew-1' }, ...extra })
const quarters = () => ({ sections: [section()], assignments: [assignment()] })
const invalid = fn => assert.throws(fn, error => error.status === 400)

async function temporaryRoot(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'shipos-quarters-test-'))
  t.after(async () => {
    assert.ok(path.basename(root).startsWith('shipos-quarters-test-'))
    await rm(root, { recursive: true, force: true })
  })
  return root
}

const requestWith = (base, cookie) => (route, body, method = body === undefined ? 'GET' : 'POST', extra = {}) => fetch(base + route, {
  method,
  headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta', ...extra },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
})

async function localFixture(t) {
  let app
  t.after(() => app?.close())
  const root = await temporaryRoot(t)
  app = await createShipOsServer({ dataDir: path.join(root, 'local'), port: 0, watchFile: '', networkAddresses: () => [] })
  const session = await fetch(app.url + '/api/session')
  assert.equal(session.status, 200)
  return { app, request: requestWith(app.url, session.headers.get('set-cookie').split(';')[0]) }
}

async function hostedFixture(t) {
  let app
  t.after(() => app?.close())
  const root = await temporaryRoot(t)
  const secret = 'quarters-test-secret-at-least-32-characters'
  app = await createHostedShipOsServer({
    dataDir: path.join(root, 'hosted'), port: 0, publicUrl: 'http://127.0.0.1:0', sharedSecret: secret, allowHttp: true,
    verifySession: async row => ({ valid: true, sub: row.wpUserId, login: row.wpUserId === '1' ? 'echoboard' : 'member', role: row.wpUserId === '1' ? 'admin' : 'viewer', name: 'Quarters test' }),
  })
  const base = `http://127.0.0.1:${app.port}`
  const login = async role => {
    const start = await fetch(base + '/auth/start', { redirect: 'manual' })
    const cookie = start.headers.get('set-cookie').split(';')[0]
    const state = new URL(start.headers.get('location')).searchParams.get('state')
    const now = Math.floor(Date.now() / 1000)
    const assertion = signWordPressAssertion({ sub: role === 'admin' ? '1' : '2', name: 'Quarters test', sid: 'a'.repeat(64), credential: 'b'.repeat(64), iss: 'https://echoboardhq.com/', aud: 'shipos', role, iat: now, exp: now + 60, jti: randomUUID(), state }, secret)
    const response = await fetch(`${base}/auth/callback?assertion=${encodeURIComponent(assertion)}`, { headers: { Cookie: cookie }, redirect: 'manual' })
    assert.equal(response.status, 302)
    return requestWith(base, response.headers.getSetCookie().find(value => value.startsWith('shipos_hosted=')).split(';')[0])
  }
  const admin = await login('admin'), viewer = await login('viewer')
  const relay = async () => {
    const created = await admin('/api/admin/relay-devices', { label: 'Quarters fixture' })
    assert.equal(created.status, 201)
    const { token } = await created.json()
    return body => fetch(base + '/api/relay/telemetry', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-ShipOS-Relay': 'telemetry-v1' }, body: JSON.stringify(body),
    })
  }
  return { base, admin, viewer, relay }
}

test('bed observations validate exact bounded records, unique identities, and complete or partial scans', () => {
  const complete = scan()
  assert.equal(validateBedScan(complete, packet()), complete)
  assert.equal(validateBedScan(scan({ complete: false })).complete, false)
  assert.equal(validateBedScan(scan({ beds: [] })).beds.length, 0)
  assert.equal(validateBedScan(scan({ beds: Array.from({ length: 512 }, (_, index) => bed(`bed-${index}`)) })).beds.length, 512)
  for (const extra of [
    { id: '' }, { id: 'bad id' }, { id: 'x'.repeat(161) }, { gridId: 'ship-1' }, { gridId: 'se-' },
    { gridName: '' }, { name: 'bad\nlabel' }, { name: 'x'.repeat(161) }, { definitionId: '' },
    { x: Infinity }, { y: NaN }, { z: 1e12 + 1 }, { functional: 1 }, { integrity: -0.01 }, { integrity: 1.01 }, { integrity: NaN },
    { owner: 'not-observation-data' },
  ]) invalid(() => validateDetectedBed(bed('bed-1', extra)))
  for (const extra of [
    { version: 2 }, { shipId: 'ship-101' }, { shipName: '' }, { complete: 'true' }, { scannedAt: 'not-a-date' },
    { scannedAt: stamp(61000) }, { beds: [bed(), bed()] }, { beds: Array.from({ length: 513 }, (_, index) => bed(`bed-${index}`)) },
    { assignments: [] },
  ]) invalid(() => validateBedScan(scan(extra)))
})

test('bed scans require a known world-mod source and valid world-bound packet timestamps', () => {
  const observed = stamp(-10000), value = scan({ scannedAt: observed })
  assert.equal(validateBedScan(value, packet({ stamp: observed })), value)
  for (const extra of [
    { source: undefined }, { source: 'client-plugin' }, { source: 'programmable-block' },
    { worldId: undefined }, { worldId: 'short' }, { worldId: 'world/with/slashes' },
    { worldId: 'unassigned-world' }, { worldId: 'hosted-world' },
    { stamp: undefined }, { stamp: 'not-a-date' }, { stamp: stamp(-20000) },
  ]) invalid(() => validateBedScan(value, packet(extra)))
  assert.equal(validatePacket(packet({ stamp: observed, bedScan: value })).bedScan, value)
  invalid(() => validatePacket(packet({ bedScan: value, source: 'client-plugin' })))
  invalid(() => validatePacket(packet({ bedScan: scan({ beds: [bed(), bed()] }) })))
})

test('quarters records enforce bounded sections, bounded labels, bed uniqueness, and same-ship section references', () => {
  const valid = quarters()
  assert.equal(validateQuartersState(valid), valid)
  assert.equal(validateQuartersState({ sections: [], assignments: [assignment({ label: '', sectionId: undefined, owner: undefined })] }).assignments.length, 1)
  assert.equal(validateQuartersState({ sections: Array.from({ length: 128 }, (_, index) => section({ id: `section-${index}` })), assignments: [] }).sections.length, 128)
  assert.equal(validateQuartersState({ sections: [], assignments: Array.from({ length: 2048 }, (_, index) => assignment({ bed: bed(`bed-${index}`), sectionId: undefined, owner: undefined })) }).assignments.length, 2048)
  for (const value of [
    { sections: [], assignments: [], extra: true },
    { sections: Array.from({ length: 129 }, (_, index) => section({ id: `section-${index}` })), assignments: [] },
    { sections: [], assignments: Array.from({ length: 2049 }, (_, index) => assignment({ bed: bed(`bed-${index}`), sectionId: undefined, owner: undefined })) },
    { sections: [section(), section()], assignments: [] },
    { sections: [section({ label: '' })], assignments: [] },
    { sections: [section({ label: 'x'.repeat(81) })], assignments: [] },
    { sections: [section({ label: 'Deck\nOne' })], assignments: [] },
    { sections: [section()], assignments: [assignment({ label: 'x'.repeat(121) })] },
    { sections: [section()], assignments: [assignment({ sectionId: 'missing-section' })] },
    { sections: [section({ shipId: 'se-202' })], assignments: [assignment()] },
    { sections: [section({ worldId: otherWorldId })], assignments: [assignment()] },
    { sections: [section()], assignments: [assignment(), assignment({ shipId: 'se-202', sectionId: undefined, owner: undefined })] },
    { sections: [section()], assignments: [assignment({ owner: { kind: 'npc', id: 'crew-1' } })] },
    { sections: [section()], assignments: [assignment({ owner: { kind: 'crew', id: 'bad owner' } })] },
  ]) invalid(() => validateQuartersState(value))
})

test('a person can own only one bed per world even across ships, while independent worlds remain independent', () => {
  const first = assignment({ sectionId: undefined })
  const other = assignment({ bed: bed('bed-2', { gridId: 'se-202' }), shipId: 'se-202', sectionId: undefined })
  invalid(() => validateQuartersState({ sections: [], assignments: [first, other] }))
  assert.equal(validateQuartersState({ sections: [], assignments: [first, { ...other, worldId: otherWorldId }] }).assignments.length, 2)
  assert.equal(validateQuartersState({ sections: [], assignments: [first, { ...other, owner: { kind: 'passenger', id: 'crew-1' } }] }).assignments.length, 2)
  assert.equal(validateQuartersState({ sections: [section(), section({ worldId: otherWorldId })], assignments: [assignment(), assignment({ worldId: otherWorldId })] }).assignments.length, 2)
})

test('optional bed designations accept four roles independently from crew or passenger ownership', () => {
  assert.equal(validateQuartersState(quarters()).assignments[0].designation, undefined, 'Legacy assignments need no designation')
  for (const designation of ['captain', 'crew', 'passenger', 'medical']) {
    const value = { sections: [section()], assignments: [assignment({ designation })] }
    assert.equal(validateQuartersState(value).assignments[0].designation, designation)
  }
  for (const kind of ['crew', 'passenger']) {
    const value = { sections: [section()], assignments: [assignment({ designation: 'medical', owner: { kind, id: 'person-1' } })] }
    assert.equal(validateQuartersState(value).assignments[0].owner.kind, kind)
  }
  for (const designation of ['', 'guest', 'Medical', 'medical-bed', null, 1, { kind: 'crew' }]) {
    invalid(() => validateQuartersState({ sections: [section()], assignments: [assignment({ designation })] }))
  }
  invalid(() => validateQuartersState({ sections: [section()], assignments: [
    assignment({ designation: 'captain' }),
    assignment({ bed: bed('bed-2'), designation: 'medical' }),
  ] }))
})

test('bed observations persist last-known scans independently of assignments, on-foot packets, world changes and delayed scans', async t => {
  let db
  t.after(() => db?.close())
  const root = await temporaryRoot(t), filename = path.join(root, 'quarters.sqlite')
  db = new DatabaseSync(filename)
  let store = createBedStore(db)
  const first = scan({ scannedAt: stamp(-20000) })
  const newer = scan({ scannedAt: stamp(-10000), beds: [bed('bed-2')] })
  const records = JSON.stringify(quarters())
  db.exec('CREATE TABLE user_records (state TEXT NOT NULL, revision INTEGER NOT NULL)')
  db.prepare('INSERT INTO user_records VALUES (?,7)').run(records)
  assert.equal(store.observe(packet({ bedScan: first })), true)
  assert.equal(store.observe(packet({ controlMode: 'character' })), false)
  assert.deepEqual(store.read(worldId), { worldId, scans: [first] })
  assert.deepEqual(store.read(otherWorldId), { worldId: otherWorldId, scans: [] })
  assert.equal(store.observe(packet({ bedScan: newer })), true)
  assert.equal(store.observe(packet({ bedScan: first })), false)
  assert.equal(store.observe(packet({ bedScan: { ...newer, beds: [] } })), false, 'Equal timestamp must not replace a scan')
  const other = scan({ beds: [bed('other-world-bed')] })
  assert.equal(store.observe(packet({ worldId: otherWorldId, bedScan: other })), true)
  assert.deepEqual(store.read(worldId).scans, [newer])
  assert.deepEqual(store.read(otherWorldId).scans, [other])
  const empty = scan({ scannedAt: stamp(-5000), beds: [] })
  assert.equal(store.observe(packet({ stamp: stamp(-4000), bedScan: empty })), true)
  assert.deepEqual({ ...db.prepare('SELECT * FROM user_records').get() }, { state: records, revision: 7 })
  db.close()
  db = new DatabaseSync(filename)
  store = createBedStore(db)
  assert.deepEqual(store.read(worldId).scans, [empty])
  assert.deepEqual(store.read(otherWorldId).scans, [other])
  invalid(() => store.read('../not-a-world'))
})

test('bed observation storage is bounded independently of saved assignments', () => {
  const db = new DatabaseSync(':memory:')
  try {
    const store = createBedStore(db)
    const base = Date.now() - 200000
    for (let index = 1; index <= 129; index++) {
      const scannedAt = new Date(base + index * 1000).toISOString()
      store.observe(packet({ stamp: scannedAt, bedScan: scan({ shipId: `se-${index}`, scannedAt }) }))
    }
    const observed = store.read(worldId).scans
    assert.equal(observed.length, 128)
    assert.equal(observed[0].shipId, 'se-129')
    assert.equal(observed.some(item => item.shipId === 'se-1'), false)
  } finally { db.close() }
})

test('relocated beds are pruned from old ships and cannot reappear through stale scans after leaving the new ship', () => {
  const db = new DatabaseSync(':memory:')
  try {
    const store = createBedStore(db)
    const base = Date.now() - 60000
    const at = seconds => new Date(base + seconds * 1000).toISOString()
    const onA = scan({ scannedAt: at(0) })
    const onB = scan({ shipId: 'se-202', shipName: 'Second ship', scannedAt: at(20), beds: [bed('bed-1', { gridId: 'se-202', gridName: 'Second ship' })] })
    const emptyB = { ...onB, scannedAt: at(40), beds: [] }
    const saved = JSON.stringify(quarters())
    db.exec('CREATE TABLE user_records (state TEXT NOT NULL, revision INTEGER NOT NULL)')
    db.prepare('INSERT INTO user_records VALUES (?,7)').run(saved)
    const observe = bedScan => store.observe(packet({ stamp: at(50), bedScan }))

    assert.equal(observe(onA), true)
    assert.equal(observe(onB), true)
    const oldA = store.read(worldId).scans.find(value => value.shipId === onA.shipId)
    assert.deepEqual(oldA.beds, [])
    assert.equal(oldA.complete, false, 'Pruning a moved bed must not imply a new complete scan of the former ship')
    assert.equal(onA.beds.length, 1, 'Observation handling must not mutate its input')
    assert.equal(observe({ ...onA, scannedAt: at(10) }), false, 'A delayed scan older than the move must not resurrect the old berth')
    assert.equal(store.read(worldId).scans.flatMap(value => value.beds).filter(value => value.id === 'bed-1').length, 1)

    assert.equal(observe(emptyB), true)
    assert.equal(observe({ ...onA, scannedAt: at(30) }), false, 'An intermediate scan must not supersede the newer empty-ship observation')
    const after = store.read(worldId).scans
    assert.equal(after.flatMap(value => value.beds).some(value => value.id === 'bed-1'), false)
    assert.deepEqual(after.find(value => value.shipId === onB.shipId), emptyB)
    assert.deepEqual({ ...db.prepare('SELECT * FROM user_records').get() }, { state: saved, revision: 7 })
  } finally { db.close() }
})

test('local quarters observations require authentication and current-world scope, reject writes, and never mutate saved assignments', async t => {
  const { app, request } = await localFixture(t)
  const route = `/api/quarters/beds?worldId=${worldId}`
  const observed = scan({ scannedAt: stamp(-20000) })
  app.ingest(packet({ stamp: stamp(-19000), bedScan: observed }))
  assert.equal((await fetch(app.url + route)).status, 401)
  const response = await request(route)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('cache-control'), /no-store/)
  assert.deepEqual(await response.json(), { worldId, scans: [observed] })
  assert.equal((await request(`/api/quarters/beds?worldId=${otherWorldId}`)).status, 409)
  assert.equal((await request('/api/quarters/beds')).status, 409)
  assert.equal((await request(route, undefined, 'GET', { Origin: 'https://attacker.example' })).status, 403)
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await request(route, { beds: [] }, method)).status, 404)
  const state = await (await request('/api/state')).json()
  const save = await request('/api/state', { worldId, expectedRevision: state.revision, state: { 'shipos-quarters': quarters() } }, 'PUT')
  assert.equal(save.status, 200)
  const saved = await save.json()
  app.ingest(packet({ sequence: 2, stamp: stamp(-15000), controlMode: 'character' }))
  assert.deepEqual((await (await request(route)).json()).scans, [observed])
  app.ingest(packet({ sequence: 3, stamp: stamp(-10000), bedScan: scan({ scannedAt: stamp(-11000), beds: [] }) }))
  assert.deepEqual(await (await request('/api/state')).json(), saved)
  const duplicate = quarters()
  duplicate.assignments.push(assignment({ bed: bed('bed-2'), shipId: 'se-202', sectionId: undefined }))
  assert.equal((await request('/api/state', { worldId, expectedRevision: saved.revision, state: { 'shipos-quarters': duplicate } }, 'PUT')).status, 400)
  assert.deepEqual(await (await request('/api/state')).json(), saved)
  app.ingest(packet({ worldId: otherWorldId, sequence: 4 }))
  assert.equal((await request(route)).status, 409)
  assert.deepEqual(await (await request(`/api/quarters/beds?worldId=${otherWorldId}`)).json(), { worldId: otherWorldId, scans: [] })
})

test('hosted quarters observations follow authenticated broadcast worlds, remain read-only, and cannot change mission assignments', async t => {
  const { base, admin, viewer, relay } = await hostedFixture(t)
  const route = `/api/quarters/beds?worldId=${worldId}`
  assert.equal((await fetch(base + route)).status, 401)
  assert.equal((await admin(route)).status, 409)
  assert.equal((await viewer(route)).status, 403)
  const observed = scan(), upload = await relay()
  assert.equal((await upload(packet({ bedScan: observed }))).status, 202)
  const response = await admin(route)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('cache-control'), /no-store/)
  assert.deepEqual(await response.json(), { worldId, scans: [observed] })
  assert.equal((await admin(`/api/quarters/beds?worldId=${otherWorldId}`)).status, 409)
  assert.equal((await admin('/api/quarters/beds')).status, 409)
  assert.equal((await viewer(route, undefined, 'GET', { Origin: 'https://attacker.example' })).status, 403)
  for (const method of ['POST', 'PUT', 'DELETE']) {
    assert.equal((await viewer(route, { beds: [] }, method)).status, 403)
    assert.equal((await admin(route, { beds: [] }, method)).status, 404)
  }
  const state = await (await admin('/api/state')).json()
  const body = { worldId: state.worldId, expectedRevision: state.revision, state: { 'shipos-quarters': quarters() } }
  assert.equal((await viewer('/api/state', body, 'PUT')).status, 403)
  const save = await admin('/api/state', body, 'PUT')
  assert.equal(save.status, 200)
  const saved = await save.json()
  const duplicate = quarters()
  duplicate.assignments.push(assignment({ bed: bed('bed-2'), shipId: 'se-202', sectionId: undefined }))
  assert.equal((await admin('/api/state', { ...body, expectedRevision: saved.revision, state: { 'shipos-quarters': duplicate } }, 'PUT')).status, 400)
  const secondWorld = await relay()
  assert.equal((await secondWorld(packet({ worldId: otherWorldId }))).status, 202)
  assert.equal((await admin(route)).status, 409)
  assert.deepEqual(await (await admin(`/api/quarters/beds?worldId=${otherWorldId}`)).json(), { worldId: otherWorldId, scans: [] })
  const backOnFoot = await relay()
  assert.equal((await backOnFoot(packet({ controlMode: 'character' }))).status, 202)
  assert.deepEqual((await (await admin(route)).json()).scans, [observed])
  assert.deepEqual(await (await admin('/api/state')).json(), saved)
})
