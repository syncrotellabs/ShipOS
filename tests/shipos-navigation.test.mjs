import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createShipOsServer } from '../runtime/server.mjs'
import { createHostedShipOsServer, signWordPressAssertion } from '../hosted/server.mjs'
import { createNavigationStore, validateNavigationPlan, navigationEnvelope, navigationFileName, serializeNavigation } from '../runtime/navigation.mjs'
import { runGameBridge, parseEnvelope } from '../runtime/game-bridge.mjs'

const worldId = 'a'.repeat(32)
const packet = (sequence = 1) => ({ worldId, worldName: 'Navigation test', sessionId: 'b'.repeat(32), stamp: new Date().toISOString(), sequence, x: 0, y: 0, z: 0, contacts: [] })
const plan = (name = 'Earth', x = 10000) => ({ destination: { id: `test-${name}`, name, kind: 'body', x, y: 0, z: 0 }, cruiseSpeed: 100 })
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const eventually = async read => { for (let i = 0; i < 100; i++) { const value = await read(); if (value) return value; await pause(50) } assert.fail('Navigation did not converge') }

async function fixture(t, { hosted = true } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'shipos-navigation-'))
  const secret = 'navigation-test-secret-at-least-32-characters'
  const servers = []
  t.after(async () => { for (const server of servers.reverse()) await server.close(); assert.ok(path.basename(root).startsWith('shipos-navigation-')); await rm(root, { recursive: true, force: true }) })
  const cloud = hosted ? await createHostedShipOsServer({ dataDir: path.join(root, 'cloud'), port: 0, publicUrl: 'http://127.0.0.1:0', sharedSecret: secret, allowHttp: true, verifySession: async row => ({ valid: true, sub: row.wpUserId, login: row.wpUserId === '1' ? 'echoboard' : 'member', role: row.wpUserId === '1' ? 'admin' : 'viewer', name: 'Test' }) }) : null
  if (cloud) servers.push(cloud)
  const cloudUrl = cloud ? `http://127.0.0.1:${cloud.port}` : ''
  const call = (base, cookie) => (route, body, method = 'POST', extra = {}) => fetch(base + route, { headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta', ...extra }, ...(body === undefined ? {} : { method, body: JSON.stringify(body) }) })
  const login = async role => {
    const start = await fetch(cloudUrl + '/auth/start', { redirect: 'manual' })
    const cookie = start.headers.get('set-cookie').split(';')[0], state = new URL(start.headers.get('location')).searchParams.get('state')
    const now = Math.floor(Date.now() / 1000)
    const assertion = signWordPressAssertion({ sub: role === 'admin' ? '1' : '2', name: 'Test', sid: 'a'.repeat(64), credential: 'b'.repeat(64), iss: 'https://echoboardhq.com/', aud: 'shipos', role, iat: now, exp: now + 60, jti: randomUUID(), state }, secret)
    const response = await fetch(`${cloudUrl}/auth/callback?assertion=${encodeURIComponent(assertion)}`, { headers: { Cookie: cookie }, redirect: 'manual' })
    assert.equal(response.status, 302)
    return call(cloudUrl, response.headers.getSetCookie().find(value => value.startsWith('shipos_hosted=')).split(';')[0])
  }
  const admin = cloud ? await login('admin') : null
  const local = async (label, extra = {}) => {
    let online = true
    const app = await createShipOsServer({ dataDir: path.join(root, label), port: 0, watchFile: '', networkAddresses: () => ['127.0.0.2'], relayFetch: (url, options) => online ? fetch(cloudUrl + new URL(url).pathname, options) : Promise.reject(Error('offline test')), ...extra })
    servers.push(app)
    const session = await fetch(app.url + '/api/session')
    const request = call(app.url, session.headers.get('set-cookie').split(';')[0])
    app.ingest(packet())
    let relay
    if (admin) {
      relay = await (await admin('/api/admin/relay-devices', { label })).json()
      assert.equal((await request('/api/admin/relay', { enabled: true, token: relay.token })).status, 200)
      await eventually(() => app.status().relay.connected)
    }
    return { app, request, relay, offline: value => { online = !value } }
  }
  return { root, cloudUrl, admin, login, local }
}

test('navigation validation, per-world persistence, clear and stale-write protection', () => {
  const db = new DatabaseSync(':memory:')
  try {
    const store = createNavigationStore(db, 'local'), before = store.read(worldId)
    assert.equal(before.plan, null)
    const saved = store.write({ worldId, expectedRevision: before.revision, authority: 'local', plan: plan() })
    assert.equal(saved.sequence, 1)
    assert.throws(() => store.write({ worldId, expectedRevision: before.revision, authority: 'local', plan: plan('Moon') }), /changed on another console/)
    assert.equal(store.read('another-world-02').plan, null)
    assert.throws(() => store.read('unassigned-world'), /stable game world/)
    for (const invalid of [{ ...plan(), cruiseSpeed: 0 }, { ...plan(), cruiseSpeed: Infinity }, { ...plan(), destination: { ...plan().destination, x: 1e13 } }, { ...plan(), destination: { ...plan().destination, name: 'bad\ncommand=foo' } }]) assert.throws(() => validateNavigationPlan(invalid))
    assert.deepEqual(validateNavigationPlan({ ...plan(), action: 'autopilot' }), plan())
    const envelope = navigationEnvelope(saved, packet())
    assert.equal(envelope.world, worldId)
    assert.equal(Buffer.from(envelope.name, 'base64').toString(), 'Earth')
    assert.equal(navigationEnvelope(saved, { ...packet(), worldId: 'another-world-02' }), null)
    assert.throws(() => serializeNavigation({ ...envelope, name: 'foo\naction=bar' }))
    const clear = store.write({ worldId, expectedRevision: saved.revision, authority: 'local', plan: null })
    assert.equal(navigationEnvelope(clear, packet()).active, '0')
  } finally { db.close() }
})

test('two independent local hosts and the hosted UI converge without overwriting newer edits or replaying offline routes', async t => {
  const { local, admin } = await fixture(t)
  const a = await local('host-a'), b = await local('host-b')
  const route = `/api/navigation?worldId=${worldId}`
  const original = await (await a.request(route)).json()
  const stale = await (await b.request(route)).json()
  const save = await a.request('/api/navigation', { worldId, expectedRevision: original.revision, authority: 'hosted', plan: plan() }, 'PUT')
  assert.equal(save.status, 200)
  const first = await save.json()
  await eventually(async () => (await (await b.request(route)).json()).revision === first.revision)
  assert.deepEqual((await (await admin(route)).json()).plan, plan())
  assert.equal((await b.request('/api/navigation', { worldId, expectedRevision: stale.revision, authority: 'hosted', plan: plan('Stale') }, 'PUT')).status, 409)
  const remote = await (await admin('/api/navigation', { worldId, expectedRevision: first.revision, authority: 'hosted', plan: plan('Moon', 20000) }, 'PUT')).json()
  await eventually(async () => (await (await a.request(route)).json()).revision === remote.revision)
  await eventually(async () => (await (await b.request(route)).json()).revision === remote.revision)
  a.offline(true)
  assert.equal((await a.request('/api/navigation', { worldId, expectedRevision: remote.revision, authority: 'hosted', plan: plan('Offline') }, 'PUT')).status, 503)
  assert.equal((await (await a.request(route)).json()).plan.destination.name, 'Moon')
  assert.equal((await (await a.request(route)).json()).synchronized, false)
  a.offline(false)
  const cleared = await (await admin('/api/navigation', { worldId, expectedRevision: remote.revision, authority: 'hosted', plan: null }, 'PUT')).json()
  await eventually(async () => (await (await a.request(route)).json()).revision === cleared.revision)
  await eventually(async () => (await (await b.request(route)).json()).plan === null)
  a.app.ingest({ ...packet(2), worldId: 'another-world-02' })
  assert.equal((await a.request(route)).status, 409)
})

test('navigation requires authorized editors, trusted origins, bound relay worlds and non-revoked keys', async t => {
  const { local, admin, login, cloudUrl } = await fixture(t)
  const a = await local('host-a'), viewer = await login('viewer')
  const route = `/api/navigation?worldId=${worldId}`
  const current = await (await admin(route)).json()
  const body = { worldId, expectedRevision: current.revision, authority: 'hosted', plan: plan() }
  assert.equal((await fetch(cloudUrl + route)).status, 401)
  assert.equal((await fetch(a.app.url + route)).status, 401)
  assert.equal((await viewer(route)).status, 403)
  assert.equal((await viewer('/api/public/flight')).status, 200)
  assert.equal((await viewer('/api/navigation', body, 'PUT')).status, 403)
  assert.equal((await admin('/api/navigation', body, 'PUT', { Origin: 'https://attacker.example' })).status, 403)
  assert.equal((await a.request('/api/navigation', body, 'PUT', { 'X-ShipOS-Client': '' })).status, 403)
  const relay = body => fetch(cloudUrl + '/api/relay/navigation', { method: 'POST', headers: { Authorization: `Bearer ${a.relay.token}`, 'Content-Type': 'application/json', 'X-ShipOS-Relay': 'navigation-v1' }, body: JSON.stringify(body) })
  assert.equal((await relay({ worldId: 'unrelated-world-01' })).status, 403)
  assert.equal((await relay({ worldId })).status, 200)
  await admin('/api/admin/relay-devices', { id: a.relay.id, revoke: true })
  assert.equal((await relay({ worldId })).status, 401)
  assert.equal((await a.request('/api/navigation', body, 'PUT')).status, 503)
})

test('same-PC navigation reaches the display file and is persisted independently of browsers', async t => {
  const { root, local } = await fixture(t, { hosted: false })
  const storage = path.join(root, 'storage')
  const a = await local('host-a', { watchFile: path.join(storage, 'ShipOSLocalTelemetry.latest.json') })
  const original = await (await a.request(`/api/navigation?worldId=${worldId}`)).json()
  const response = await a.request('/api/navigation', { worldId, expectedRevision: original.revision, authority: 'local', plan: plan() }, 'PUT')
  assert.equal(response.status, 200)
  const envelope = parseEnvelope(await readFile(path.join(storage, navigationFileName), 'utf8'))
  assert.equal(envelope.active, '1'); assert.equal(envelope.session, packet().sessionId)
  // A second connection to the persistent DB reads the same route, not browser storage.
  const db = new DatabaseSync(path.join(a.app.dataDir, 'shipos.sqlite'))
  try { assert.deepEqual(createNavigationStore(db, 'local').read(worldId).plan, plan()) } finally { db.close() }
})

test('Windows collector writes navigation only for the active authenticated bridge and carries game chat to the host AI', async t => {
  let aiRequest
  const { root, local } = await fixture(t, { hosted: false })
  const a = await local('host-a', { aiFetch: async (_url, options) => { aiRequest = JSON.parse(options.body); return Response.json({ choices: [{ message: { content: 'Destination Earth, cruise ETA 100 seconds.' } }] }) } })
  await a.request('/api/admin/sharing', { enabled: true, address: '127.0.0.2' })
  const bridge = await (await a.request('/api/admin/bridge-devices', { label: 'Windows test' })).json()
  const current = await (await a.request(`/api/navigation?worldId=${worldId}`)).json()
  await a.request('/api/navigation', { worldId, expectedRevision: current.revision, authority: 'local', plan: plan() }, 'PUT')
  await a.request('/api/admin/ai', { enabled: true, model: 'test-model', host: '127.0.0.1' })
  await a.request('/api/admin/game-chat', { enabled: true, proactiveMinutes: 0 })
  const storageDir = path.join(root, 'collector'); await mkdir(storageDir)
  await writeFile(path.join(storageDir, 'ShipOSLocalTelemetry.latest.json'), JSON.stringify(packet(2)))
  const controller = new AbortController()
  const running = runGameBridge({ storageDir, token: bridge.token, url: bridge.bridgeUrl }, { signal: controller.signal, intervalMs: 10, log: () => {}, error: () => {} })
  try {
    const nav = await eventually(async () => { try { return parseEnvelope(await readFile(path.join(storageDir, navigationFileName), 'utf8')) } catch { return null } })
    assert.equal(nav.session, packet().sessionId); assert.equal(nav.world, worldId); assert.equal(nav.active, '1')
    const requestId = `shipos-chat-${'a'.repeat(32)}-1`
    const chat = { version: '1', session: packet().sessionId, world: worldId, request: requestId, stamp: new Date().toISOString(), player: Buffer.from('Pilot').toString('base64'), message: Buffer.from('Where are we going and when will we arrive?').toString('base64') }
    await writeFile(path.join(storageDir, 'ShipOSLocalTelemetry.chat-request.txt'), Object.entries(chat).map(([key, value]) => `${key}=${value}`).join('\n'))
    await eventually(async () => { await a.app.processBridgeGameChat(); return aiRequest })
    assert.match(JSON.stringify(aiRequest), /Planned destination: Earth/)
    assert.match(JSON.stringify(aiRequest), /Cruise ETA: 100 seconds/)
    const reply = await eventually(async () => { try { return parseEnvelope(await readFile(path.join(storageDir, 'ShipOSLocalTelemetry.chat-reply.txt'), 'utf8')) } catch { return null } })
    assert.match(Buffer.from(reply.message, 'base64').toString(), /Earth/)
    const other = await (await a.request('/api/admin/bridge-devices', { label: 'Other bridge' })).json()
    const response = await fetch(other.bridgeUrl, { method: 'POST', headers: { Authorization: `Bearer ${other.token}`, 'Content-Type': 'application/json', 'X-ShipOS-Bridge': 'v1' }, body: JSON.stringify({ navigationProtocol: 1 }) })
    assert.equal((await response.json()).navigation, null)
  } finally { controller.abort(); await running }
})
