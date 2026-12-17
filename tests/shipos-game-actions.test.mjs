import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createCrewCommands, serializeCrewEnvelope } from '../runtime/crew-commands.mjs'
import { createShipOsServer } from '../runtime/server.mjs'
import { parseEnvelope } from '../runtime/game-bridge.mjs'

const member = { id: 'crew-test-01', name: 'Ada', role: 'Engineer', shift: 'Unassigned', status: 'Hired', clearance: 'Crew', employment: 'hired', npcRole: 'REPAIR', npcModel: 'Default_Astronaut_Female', suitColor: '#aabbcc' }
const packet = () => ({ source: 'local-mod', worldId: 'test-world-01', sessionId: 'session-test-01', stamp: new Date().toISOString(), x: 0, y: 0, z: 0, contacts: [], crewSupport: { protocol: 1, ready: true, reason: 'Ready', creditsReady: true } })
function fixture(t) {
  const db = new DatabaseSync(':memory:'); t.after(() => db.close())
  let now = Date.now()
  const context = { worldId: 'test-world-01', deviceId: 'device-01', packet: packet(), transport: true, state: { 'shipos-crew-roster': [member] } }
  const queue = createCrewCommands(db, () => context, () => now)
  return { db, context, queue, advance: amount => { now += amount } }
}
const resultFor = (command, status = 'confirmed') => ({ version: '1', id: command.id, session: command.session, world: command.world, status, entityId: '123456789123456789', message: Buffer.from('Game confirmed').toString('base64') })

test('deployment review uses saved parameters and a crew berth without issuing game commands', t => {
  const { db, queue, context } = fixture(t)
  context.state['shipos-quarters'] = { sections: [{ worldId: context.worldId, shipId: 'ship-a', id: 'medical', label: 'Sickbay' }], assignments: [
    { worldId: context.worldId, shipId: 'ship-a', bed: { id: 'passenger-bed', name: 'Passenger bed' }, label: '', owner: { kind: 'passenger', id: member.id } },
    { worldId: 'other-world', shipId: 'ship-a', bed: { id: 'other-bed', name: 'Other bed' }, label: '', owner: { kind: 'crew', id: member.id } },
    { worldId: context.worldId, shipId: 'ship-a', bed: { id: 'crew-bed', name: 'Inset bed' }, label: 'Medical 01', sectionId: 'medical', designation: 'medical', owner: { kind: 'crew', id: member.id } },
  ] }
  const input = { worldId: context.worldId, crewId: member.id }
  const plan = queue.plan(input)
  assert.equal(plan.canRequest, true)
  assert.equal(plan.profile.name, 'Ada')
  assert.equal(plan.berth.bedId, 'crew-bed')
  assert.equal(plan.berth.sectionLabel, 'Sickbay')
  assert.match(plan.warnings.join(' '), /Medical berth/)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crew_commands').get().n, 0)
  assert.equal(queue.deliver(context.deviceId), null)
  context.packet.stamp = new Date(Date.now() + 1000).toISOString()
  assert.equal(queue.plan(input).fingerprint, plan.fingerprint, 'telemetry ticks do not invalidate review')
  context.state['shipos-quarters'].assignments[2].label = 'Medical 02'
  assert.throws(() => queue.request({ ...input, fingerprint: plan.fingerprint }), /changed/)
  const next = queue.plan(input)
  const receipt = queue.request({ ...input, fingerprint: next.fingerprint })
  assert.equal(queue.request({ ...input, fingerprint: next.fingerprint }).id, receipt.id)
  assert.equal(queue.plan(input).canRequest, false)
  const command = queue.deliver(context.deviceId)
  assert.equal(command.name, Buffer.from('Ada').toString('base64'))
  assert.equal(command.bedId, undefined, 'berth is never a spawn coordinate or NPC order')
  queue.accept(resultFor(command), context.deviceId)
  const confirmed = queue.plan(input)
  assert.equal(confirmed.previous.entityId, '123456789123456789')
  assert.match(confirmed.blockers.join(' '), /does not prove.*still alive/)
})

test('deployment review invalidates changed profile, session and bridge; reports offline or unhired blockers', t => {
  const { queue, context } = fixture(t)
  const input = { worldId: context.worldId, crewId: member.id }
  const initial = queue.plan(input)
  assert.equal(initial.berth, null)
  for (const change of [() => { context.state['shipos-crew-roster'] = [{ ...member, name: 'Ada New' }] }, () => { context.packet.sessionId = 'session-changed' }, () => { context.deviceId = 'device-new' }]) {
    const plan = queue.plan(input); change()
    assert.throws(() => queue.request({ ...input, fingerprint: plan.fingerprint }), /changed/)
  }
  context.transport = false
  assert.equal(queue.plan(input).canRequest, false)
  context.state['shipos-crew-roster'] = [{ ...member, employment: 'available' }]
  assert.equal(queue.plan(input).profile, null)
  assert.match(queue.plan(input).blockers.join(' '), /hire them/)
  assert.throws(() => queue.plan({ ...input, worldId: 'another-world' }), /world changed/)
})

test('NPC queue requires a fresh supported session and a saved hired profile', t => {
  const { queue, context } = fixture(t)
  const request = () => queue.request({ worldId: context.worldId, crewId: member.id })
  context.packet.crewSupport.ready = false; assert.throws(request)
  context.packet.crewSupport.ready = true; context.state['shipos-crew-roster'] = [{ ...member, employment: 'available' }]; assert.throws(request)
  context.state['shipos-crew-roster'] = [member]; context.packet.stamp = new Date(0).toISOString(); assert.throws(request)
  context.packet = packet(); context.transport = false; assert.throws(request)
  context.transport = true
  const queued = request()
  assert.equal(queued.status, 'queued')
  assert.equal(request().id, queued.id)
  assert.equal(queue.deliver('other-device'), null)
  const command = queue.deliver(context.deviceId)
  assert.equal(command.role, 'REPAIR')
  assert.equal(command.model, 'Default_Astronaut_Female')
  assert.equal(Buffer.from(command.name, 'base64').toString(), 'Ada')
  assert.deepEqual(parseEnvelope(serializeCrewEnvelope(command)), command)
  assert.equal(queue.accept(resultFor(command), 'other-device'), false)
  assert.equal(queue.accept({ ...resultFor(command), session: 'another-session' }, context.deviceId), false)
  assert.equal(queue.accept(resultFor(command), context.deviceId), true)
  assert.equal(queue.status().requests[0].status, 'confirmed')
  assert.equal(request().id, queued.id)
})

test('expired delivered requests remain blocked, late confirmations and restarts preserve receipts', t => {
  const { db, queue, context, advance } = fixture(t)
  const first = queue.request({ worldId: context.worldId, crewId: member.id })
  const command = queue.deliver(context.deviceId)
  advance(121000)
  assert.equal(queue.status().requests[0].status, 'unconfirmed')
  assert.equal(queue.deliver(context.deviceId), null)
  assert.equal(queue.accept(resultFor(command), context.deviceId), true)
  const reopened = createCrewCommands(db, () => context)
  assert.equal(reopened.request({ worldId: context.worldId, crewId: member.id }).id, first.id)
  assert.equal(reopened.status().requests[0].status, 'confirmed')
})

test('world/session changes never deliver old commands and unsent requests can expire safely', t => {
  const { queue, context, advance } = fixture(t)
  queue.request({ worldId: context.worldId, crewId: member.id })
  context.packet.sessionId = 'different-session'
  assert.equal(queue.deliver(context.deviceId), null)
  advance(121000)
  assert.equal(queue.status().requests[0].status, 'failed')
})

test('credit requests have stable retry IDs, reject unsafe amounts, and require exact game balance evidence', t => {
  const { queue, context } = fixture(t)
  const body = { worldId: context.worldId, amount: 1_000_000, requestId: 'request-test-01' }
  for (const amount of [0, -1, 1.5, 1_000_000_001]) assert.throws(() => queue.requestCredits({ ...body, amount }))
  const requested = queue.requestCredits(body)
  assert.equal(queue.requestCredits(body).id, requested.id)
  assert.throws(() => queue.requestCredits({ ...body, amount: 99 }), /different credit amount/)
  const command = queue.deliver(context.deviceId)
  assert.equal(parseEnvelope(serializeCrewEnvelope(command)).amount, '1000000')
  assert.equal(queue.accept(resultFor(command), context.deviceId), false)
  assert.equal(queue.accept({ ...resultFor(command), balanceBefore: '50', balanceAfter: '1000000' }, context.deviceId), false)
  assert.equal(queue.accept({ ...resultFor(command), balanceBefore: '50', balanceAfter: '1000050' }, context.deviceId), true)
  assert.equal(queue.requestCredits(body).id, requested.id)
  assert.notEqual(queue.requestCredits({ ...body, requestId: 'request-test-02' }).id, requested.id)
})

test('local admin authorizes commands; a bridge can only deliver matching receipts, with exactly-once ledger credit', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'shipos-actions-test-'))
  const app = await createShipOsServer({ port: 0, watchFile: '', dataDir: directory, networkAddresses: () => ['127.0.0.2'] })
  t.after(async () => { await app.close(); assert.ok(path.basename(directory).startsWith('shipos-actions-test-')); await rm(directory, { recursive: true }) })
  const session = await fetch(app.url + '/api/session'), cookie = session.headers.get('set-cookie').split(';')[0]
  const request = (route, body, method = body ? 'POST' : 'GET') => fetch(app.url + route, { method, headers: { Cookie: cookie, 'X-ShipOS-Client': 'local-beta', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  await request('/api/admin/sharing', { enabled: true, address: '127.0.0.2' })
  const bridge = await (await request('/api/admin/bridge-devices', { label: 'Game test' })).json()
  const exchange = body => fetch(bridge.bridgeUrl, { method: 'POST', headers: { Authorization: `Bearer ${bridge.token}`, 'X-ShipOS-Bridge': 'v1', 'Content-Type': 'application/json' }, body: JSON.stringify({ commandProtocol: 1, ...body }) }).then(response => response.json())
  await exchange({ telemetry: packet() })
  const initial = await (await request('/api/state')).json()
  assert.equal((await request('/api/state', { worldId: initial.worldId, expectedRevision: initial.revision, state: { 'shipos-crew-roster': [member] } }, 'PUT')).status, 200)
  assert.equal((await fetch(app.url + '/api/admin/crew/spawn', { method: 'POST', headers: { 'X-ShipOS-Client': 'local-beta', 'Content-Type': 'application/json' }, body: JSON.stringify({ worldId: initial.worldId, crewId: member.id }) })).status, 401)
  const planUrl = `/api/admin/crew/plan?worldId=${initial.worldId}&crewId=${member.id}`
  assert.equal((await fetch(app.url + planUrl)).status, 401)
  assert.equal((await (await request('/api/crew')).json()).canRequest, true)
  const plan = await (await request(planUrl)).json()
  assert.equal(plan.canRequest, true)
  assert.equal((await exchange({})).crewCommand, null)
  assert.equal((await request('/api/admin/crew/spawn', { worldId: initial.worldId, crewId: member.id, fingerprint: 'stale' })).status, 409)
  assert.equal((await request('/api/admin/crew/spawn', { worldId: initial.worldId, crewId: member.id, fingerprint: plan.fingerprint })).status, 202)
  const deployed = (await exchange({})).crewCommand
  assert.equal(deployed.role, 'REPAIR')
  await exchange({ crewResult: resultFor(deployed) })
  const money = { worldId: initial.worldId, amount: 1000000, requestId: 'request-credits-01' }
  assert.equal((await request('/api/admin/cheats/credits', money)).status, 202)
  const command = (await exchange({})).crewCommand
  assert.equal(command.kind, 'credits')
  assert.equal((await (await request('/api/state')).json()).state['shipos-bank-entries'], undefined)
  const result = { ...resultFor(command), balanceBefore: '42', balanceAfter: '1000042' }
  assert.equal((await exchange({ crewResult: result })).acceptedCrewResult, true)
  assert.equal((await exchange({ crewResult: result })).acceptedCrewResult, true)
  const after = await (await request('/api/state')).json()
  assert.equal(after.state['shipos-bank-entries'].length, 1)
  assert.equal(after.state['shipos-bank-entries'][0].amount, 1000000)
  assert.equal(after.revision, 2)
  // Editing or restoring the ledger must not make an old receipt pay out again.
  assert.equal((await request('/api/state', { worldId: after.worldId, expectedRevision: after.revision, state: { ...after.state, 'shipos-bank-entries': [] } }, 'PUT')).status, 200)
  await exchange({ crewResult: result })
  assert.deepEqual((await (await request('/api/state')).json()).state['shipos-bank-entries'], [])
})

test('game adapter requires explicit approval, local single player, persistent receipts and bank readback', async () => {
  const source = await readFile(new URL('../public/shipos/addons/shipos-local-telemetry-mod/ShipOSLocalTelemetry/Data/Scripts/ShipOSLocalTelemetry/ShipOSCrew.cs', import.meta.url), 'utf8')
  for (const guard of ['MultiplayerActive', 'SteamUserId', 'crew approve', 'credits approve', 'WriteFileInWorldStorage', 'SpawnBotQueuedWithId', 'RequestChangeBalance', 'TryGetBalanceInfo', 'balance == expected', 'FindFreePlace']) assert.ok(source.includes(guard), guard)
  assert.ok(source.indexOf('CompleteCrew(command, "unconfirmed", "Credit change approved') < source.indexOf('RequestChangeBalance(amount)'))
})

test('December mod compilation fixes retain the VRage namespace and instance contact scanner', async () => {
  const base = new URL('../public/shipos/addons/shipos-local-telemetry-mod/', import.meta.url)
  const script = 'ShipOSLocalTelemetry/Data/Scripts/ShipOSLocalTelemetry/'
  const crew = await readFile(new URL(script + 'ShipOSCrew.cs', base), 'utf8')
  const session = await readFile(new URL(script + 'ShipOSLocalTelemetrySession.cs', base), 'utf8')
  const project = await readFile(new URL('ShipOSLocalTelemetry.ModCheck.csproj', base), 'utf8')
  assert.match(crew, /^using VRage;$/m)
  assert.match(session, /private void AppendContacts\(StringBuilder packet, IMyEntity subject, Vector3D origin\)/)
  assert.doesNotMatch(session, /static void AppendContacts\(/)
  assert.match(project, /<Compile Include="ShipOSLocalTelemetry\\Data\\Scripts\\ShipOSLocalTelemetry\\\*\.cs"/)
})
