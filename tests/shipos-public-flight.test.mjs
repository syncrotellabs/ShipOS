import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createHostedShipOsServer } from '../hosted/server.mjs'
import { publicFlightSnapshot, publicFlightAsset } from '../hosted/public-flight.mjs'

const stamp = new Date().toISOString()
const packet = {
  worldId: 'private-world', worldName: 'PRIVATE_WORLD', sessionId: 'PRIVATE_SESSION',
  x: 123.45, y: 67, z: 89, ship: 'Public ship label', stamp, speed: 42,
  forwardX: 0, forwardY: 0, forwardZ: -1, gravityY: -9.81, upY: 1, surfaceAltitude: 700,
  notes: 'PRIVATE_NOTES', controller: 'PRIVATE_CONTROLLER', batteryPercent: 40,
  nonFunctionalBlocks: [{ id: 'se-block-1', name: 'PRIVATE_DAMAGED_BLOCK' }],
  crewSupport: { ready: true, reason: 'PRIVATE_CREW' }, bedScan: { beds: ['PRIVATE_BED'] },
  contacts: [{ id: 'PRIVATE_ENTITY_ID', name: 'Public GPS label', kind: 'gps', x: 1, y: 2, z: 3, notes: 'PRIVATE_CONTACT_NOTE', owner: 'PRIVATE_OWNER', storageName: 'PRIVATE_SAVE_PATH', customFutureField: 'PRIVATE_FUTURE' }],
  terrainScan: [{ row: 0, column: 0, ahead: 100, lateral: 0, clearance: 50, surfaceDelta: 2, privateField: 'PRIVATE_TERRAIN' }],
  fleet: [{ id: 'PRIVATE_GRID_ID', name: 'Public drone label', kind: 'ship', x: 4, y: 5, z: 6, bedScan: { private: 'PRIVATE_FLEET' }, nonFunctionalBlocks: ['PRIVATE_DAMAGE'] }],
}
const plan = { destination: { id: 'PRIVATE_DEST_ID', name: 'Public destination', kind: 'gps', x: 5000, y: 100, z: 0, notes: 'PRIVATE_DEST_NOTE' }, cruiseSpeed: 100, private: 'PRIVATE_PLAN' }

test('public flight projection exposes opted-in labels/XYZ and only the allowed instrument fields', () => {
  const snapshot = publicFlightSnapshot(packet, plan, stamp)
  assert.equal(snapshot.connected, true)
  assert.equal(snapshot.packet.x, 123.45)
  assert.equal(snapshot.packet.ship, 'Public ship label')
  assert.equal(snapshot.packet.contacts[0].name, 'Public GPS label')
  assert.equal(snapshot.packet.contacts[1].name, 'Public drone label')
  assert.equal(snapshot.course.destination.name, 'Public destination')
  assert.equal(snapshot.course.cruiseSpeed, 100)
  assert.deepEqual(snapshot.packet.terrainScan[0], { row: 0, column: 0, ahead: 100, lateral: 0, clearance: 50, surfaceDelta: 2 })
  assert.doesNotMatch(JSON.stringify(snapshot), /PRIVATE_|batteryPercent|bedScan|crewSupport|worldId|sessionId|notes|controller|nonFunctionalBlocks/)
  assert.equal(publicFlightSnapshot(packet, plan, stamp, Date.parse(stamp) + 31_000).connected, false)
  assert.deepEqual(publicFlightSnapshot(null, plan), { connected: false, receivedAt: null, packet: null, course: null })
  assert.equal(publicFlightSnapshot(packet, null, stamp).course, null)
})

test('public HTTP feed is read-only, world-scoped, private-route denying and independent of WordPress', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'shipos-public-'))
  const staticDir = path.join(root, 'dist'), dataDir = path.join(root, 'data')
  await mkdir(path.join(staticDir, 'assets'), { recursive: true })
  await writeFile(path.join(staticDir, 'index.html'), '<html>Public shell</html>')
  await writeFile(path.join(staticDir, 'assets/index-fixture.js'), '/* public app */')
  await writeFile(path.join(root, 'private.txt'), 'PRIVATE_FILE')
  await symlink(path.join(root, 'private.txt'), path.join(staticDir, 'assets/escape.js'))
  const app = await createHostedShipOsServer({ dataDir, staticDir, port: 0, publicUrl: 'http://127.0.0.1:0', allowHttp: true, sharedSecret: 'public-flight-test-secret-32-characters', verifySession: () => { throw Error('WordPress must not be called') } })
  const db = new DatabaseSync(path.join(dataDir, 'shipos-hosted.sqlite'))
  t.after(async () => { db.close(); await app.close(); await rm(root, { recursive: true }) })
  const base = `http://127.0.0.1:${app.port}`
  assert.equal((await (await fetch(base + '/api/public/flight')).json()).packet, null)
  assert.equal(db.prepare('SELECT count(*) AS count FROM navigation_plans').get().count, 0, 'public reads must never initialize a navigation plan')
  db.prepare('INSERT INTO relayPackets(relayId,worldId,stamp,receivedAt,packet) VALUES (?,?,?,?,?)').run('private-relay', packet.worldId, stamp, stamp, JSON.stringify(packet))
  db.prepare('INSERT INTO navigation_plans VALUES (?,?,0,?,?)').run(packet.worldId, 'PRIVATE_REVISION', JSON.stringify(plan), stamp)
  const before = db.prepare('SELECT * FROM worlds').all()
  const response = await fetch(base + '/api/public/flight?worldId=another-world')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('cache-control'), /no-store/)
  const payload = await response.json()
  assert.equal(payload.packet.ship, packet.ship)
  assert.equal(payload.course.destination.name, plan.destination.name)
  assert.doesNotMatch(JSON.stringify(payload), /PRIVATE_/)
  for (const route of ['/', '/?page=story', '/index.html', '/assets/index-fixture.js']) assert.equal((await fetch(base + route, { redirect: 'manual' })).status, 200, route)
  assert.equal((await fetch(base + '/assets/escape.js')).status, 403)
  for (const route of ['/api/state', '/api/status', '/api/fleet', '/api/admin/comms', '/api/navigation', '/api/quarters/beds', '/api/telemetry/latest', '/api/telemetry/history', '/api/admin/backup', '/api/admin/relay-devices', '/api/ai/models']) assert.equal((await fetch(base + route)).status, 401, route)
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await fetch(base + '/api/public/flight', { method, headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 405)
    assert.equal((await fetch(base + '/api/navigation', { method, headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401)
  }
  for (const route of ['/shipos/downloads/RELEASE-MANIFEST.json', '/shipos/addons/mod.zip', '/runtime/server.mjs', '/assets/index-fixture.js.map', '/private.txt']) assert.equal((await fetch(base + route, { redirect: 'manual' })).status, 302, route)
  assert.deepEqual(db.prepare('SELECT * FROM worlds').all(), before)
  assert.equal(db.prepare('SELECT count(*) AS count FROM navigation_plans').get().count, 1)
})

test('spectator UI cannot initialize mission storage or private controls; public assets are tightly scoped', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  const view = source.slice(source.indexOf('export function PublicFlightView'), source.indexOf('export function ShipOSPage'))
  assert.match(view, /ShipSystemMap/)
  assert.match(view, /ShipFlightDirector/)
  assert.doesNotMatch(view, /usePersistentState|useSharedNavigation|localApi|MissionWorkspace|MapPlanner|configuration|RecordEditor/)
  const app = await readFile(new URL('../src/PublicFlightApp.tsx', import.meta.url), 'utf8')
  assert.match(app, /\/api\/public\/flight/)
  assert.doesNotMatch(app, /api\/state|api\/navigation|Mission control|ModDownloads|BetaNotice/)
  const bridge = await readFile(new URL('../wordpress/shipos-sso.php', import.meta.url), 'utf8')
  assert.match(bridge, /user_login === 'echoboard'/)
  assert.equal((bridge.match(/'role'\s*=>\s*shipos_sso_role\(\$user\)/g) || []).length, 2)
  for (const route of ['/', '/assets/index-abc.js', '/assets/font.woff2', '/shipos/textures/planets/moon-lro-1024.jpg']) assert.equal(publicFlightAsset(route), true)
  for (const route of ['/assets/../private.json', '/assets/app.js.map', '/shipos/portrait-sheet.png', '/shipos/downloads/Setup.exe', '/runtime/server.mjs']) assert.equal(publicFlightAsset(route), false)
})
