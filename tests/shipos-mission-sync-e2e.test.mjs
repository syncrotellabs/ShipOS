import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { createHostedShipOsServer, signWordPressAssertion } from '../hosted/server.mjs'
import { createShipOsServer } from '../runtime/server.mjs'
import { missionRecords } from '../runtime/mission-sync.mjs'
import { createCovenantState, reconcilePeople, reconcilePortraitContacts } from '../src/covenant.ts'
import { portraitOptions } from '../src/portraitCatalog.ts'

const secret = 'mission-sync-real-server-fixture-secret-at-least-32-characters'
const worldId = 'real-server-mission-world'
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const eventually = async read => {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await read()
    if (result) return result
    await pause(30)
  }
  assert.fail('Real-server mission copies did not converge')
}

test('real local and hosted servers replicate vessel, crew, beds and ledger bidirectionally without device preferences or public leaks', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'shipos-mission-e2e-'))
  let local, hosted
  t.after(async () => { if (local) await local.close(); if (hosted) await hosted.close(); await rm(root, { recursive: true, force: true }) })
  hosted = await createHostedShipOsServer({ dataDir: path.join(root, 'hosted'), port: 0, publicUrl: 'http://127.0.0.1:0', allowHttp: true, sharedSecret: secret, verifySession: async row => ({ valid: true, sub: row.wpUserId, name: 'Test owner', login: 'echoboard', role: 'admin' }) })
  const hostedUrl = `http://127.0.0.1:${hosted.port}`
  const start = await fetch(hostedUrl + '/auth/start', { redirect: 'manual' })
  const state = new URL(start.headers.get('location')).searchParams.get('state')
  const now = Math.floor(Date.now() / 1000)
  const assertion = signWordPressAssertion({ sub: '1', name: 'Test owner', sid: 'a'.repeat(64), credential: 'b'.repeat(64), iss: 'https://echoboardhq.com/', aud: 'shipos', role: 'admin', iat: now, exp: now + 60, jti: randomUUID(), state }, secret)
  const callback = await fetch(`${hostedUrl}/auth/callback?assertion=${encodeURIComponent(assertion)}`, { headers: { Cookie: start.headers.get('set-cookie').split(';')[0] }, redirect: 'manual' })
  assert.equal(callback.status, 302)
  const hostedCookie = callback.headers.getSetCookie().find(value => value.startsWith('shipos_hosted=')).split(';')[0]
  const request = (base, cookie) => (route, body, method = 'POST') => fetch(base + route, { headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' }, ...(body === undefined ? {} : { method, body: JSON.stringify(body) }) })
  const owner = request(hostedUrl, hostedCookie)
  let localRequest
  const startLocal = async () => {
    local = await createShipOsServer({ dataDir: path.join(root, 'local'), port: 0, watchFile: '', networkAddresses: () => [], relayFetch: (url, options) => fetch(hostedUrl + new URL(url).pathname, options) })
    const session = await fetch(local.url + '/api/session')
    assert.equal(session.status, 200)
    localRequest = request(local.url, session.headers.get('set-cookie').split(';')[0])
  }
  await startLocal()
  const telemetry = { worldId, worldName: 'Private integration system', sessionId: 'real-server-session', stamp: new Date().toISOString(), sequence: 1, x: 0, y: 0, z: 0, contacts: [] }
  local.ingest(telemetry)
  const read = async api => {
    const response = await api('/api/state')
    assert.equal(response.status, 200)
    return response.json()
  }
  const save = async (api, fullState) => {
    const current = await read(api)
    const response = await api('/api/state', { worldId: current.worldId, expectedRevision: current.revision, state: fullState }, 'PUT')
    assert.equal(response.status, 200, await response.clone().text())
    return response.json()
  }
  const bed = { id: 'bed-one', gridId: 'se-100', gridName: 'Secret ship', name: 'Inset Bed', definitionId: 'MyObjectBuilder_Cockpit/InsetBed', x: 0, y: 0, z: 0, functional: true, integrity: 1 }
  const seed = {
    'shipos-covenant': { ...createCovenantState(), vessel: { id: 'se-100', worldId, name: 'PRIVATE_VESSEL_ONE', captain: 'Private captain', homePort: 'Port Home', services: ['passenger', 'medical'], available: true, cargoCapacityKg: 5000 }, cruisePlan: { mode: 'target', unit: 'days', minMinutes: 14 * 1440 } },
    'shipos-crew-roster': [{ id: 'doctor-one', name: 'PRIVATE_DOCTOR_ONE', role: 'Doctor', shift: 'Day', status: 'On duty', clearance: 'Medical', employment: 'hired' }],
    'shipos-bank-entries': [{ id: 'private-bank-one', date: '2026-12-17', kind: 'income', vendor: 'Private charter', category: 'Charters', amount: 5000, recurring: false, notes: 'PRIVATE_LEDGER_NOTE' }],
    'shipos-quarters': { sections: [{ id: 'medical-deck', worldId, shipId: 'se-100', label: 'Medical deck' }], assignments: [{ worldId, shipId: 'se-100', bed, label: 'Medical bed', sectionId: 'medical-deck', designation: 'medical', owner: { kind: 'crew', id: 'doctor-one' } }] },
    'shipos-contact-notes': { 'port-one': 'Private docking instructions' },
    'shipos-ai-model': 'local-only-model:latest',
    'shipos-alarm-audio-muted': true,
  }
  seed['shipos-covenant'] = reconcilePortraitContacts(reconcilePeople(seed['shipos-covenant'], seed['shipos-crew-roster'], []), worldId, portraitOptions)
  seed['shipos-quarters'].retiredShips = [{ worldId, shipId: 'se-90', replacedByShipId: 'se-100' }]
  seed['shipos-quarters'].assignments.push({ worldId, shipId: 'se-100', bed: { ...bed, id: 'guest-bed' }, label: 'Guest berth', designation: 'passenger', passengerAvailable: true })
  assert.equal(seed['shipos-covenant'].people.length, portraitOptions.length + 1)
  await save(localRequest, seed)
  assert.deepEqual((await read(owner)).state, {})
  const relayResponse = await owner('/api/admin/relay-devices', { label: 'Real integration host' })
  assert.equal(relayResponse.status, 201)
  const relay = await relayResponse.json()
  assert.equal((await localRequest('/api/admin/relay', { enabled: true, token: relay.token })).status, 200)
  await eventually(() => local.status().relay.connected)
  assert.deepEqual((await read(owner)).state, {}, 'telemetry alone cannot copy private records')
  const grant = await owner('/api/admin/relay-devices', { id: relay.id, missionSync: true, worldId })
  assert.equal(grant.status, 200, await grant.clone().text())
  const optedIn = await localRequest('/api/admin/mission-sync', { enabled: true, worldId })
  assert.equal(optedIn.status, 200, await optedIn.clone().text())
  const parity = async () => {
    await local.syncMissionRecords()
    const localState = await read(localRequest), hostedState = await read(owner)
    return isDeepStrictEqual(missionRecords(localState.state), missionRecords(hostedState.state)) ? { localState, hostedState } : null
  }
  let copies = await eventually(parity)
  assert.deepEqual(copies.hostedState.state, missionRecords(seed))
  assert.equal(copies.hostedState.worldId, worldId)
  assert.equal(copies.localState.state['shipos-ai-model'], 'local-only-model:latest')
  assert.equal('shipos-ai-model' in copies.hostedState.state, false)
  assert.equal('shipos-alarm-audio-muted' in copies.hostedState.state, false)
  const hostedEdited = structuredClone(copies.hostedState.state)
  hostedEdited['shipos-covenant'].vessel.name = 'PRIVATE_VESSEL_HOSTED_EDIT'
  hostedEdited['shipos-covenant'].cruisePlan = { mode: 'range', unit: 'days', minMinutes: 10 * 1440, maxMinutes: 30 * 1440 }
  hostedEdited['shipos-ai-model'] = 'hosted-only-model:latest'
  hostedEdited['shipos-quarters'].assignments.find(item => item.bed.id === 'guest-bed').passengerAvailable = false
  await save(owner, hostedEdited)
  copies = await eventually(parity)
  assert.equal(copies.localState.state['shipos-covenant'].vessel.name, 'PRIVATE_VESSEL_HOSTED_EDIT')
  assert.equal(copies.localState.state['shipos-ai-model'], 'local-only-model:latest')
  assert.equal(copies.localState.state['shipos-quarters'].assignments.find(item => item.bed.id === 'guest-bed').passengerAvailable, false)
  assert.deepEqual(copies.localState.state['shipos-quarters'].retiredShips, seed['shipos-quarters'].retiredShips)
  const localEdited = structuredClone(copies.localState.state)
  localEdited['shipos-crew-roster'][0].name = 'PRIVATE_DOCTOR_LOCAL_EDIT'
  localEdited['shipos-bank-entries'].push({ id: 'private-bank-two', date: '2026-12-18', kind: 'expense', vendor: 'Crew payroll', category: 'Crew', amount: 1200, recurring: false, notes: 'A local ledger update' })
  localEdited['shipos-quarters'].sections[0].label = 'Expanded sickbay'
  await save(localRequest, localEdited)
  copies = await eventually(parity)
  assert.equal(copies.hostedState.state['shipos-crew-roster'][0].name, 'PRIVATE_DOCTOR_LOCAL_EDIT')
  assert.equal(copies.hostedState.state['shipos-bank-entries'].length, 2)
  assert.equal(copies.hostedState.state['shipos-quarters'].sections[0].label, 'Expanded sickbay')
  assert.equal(copies.hostedState.state['shipos-ai-model'], 'hosted-only-model:latest')
  assert.equal(local.status().missionSync.connected, true)

  // Persisted opt-in and common ancestor survive a helper restart.
  await local.close()
  local = null
  await startLocal()
  const afterRestart = await read(owner)
  afterRestart.state['shipos-contact-notes']['port-one'] = 'Updated while the helper was restarting'
  await save(owner, afterRestart.state)
  copies = await eventually(parity)
  assert.equal(copies.localState.state['shipos-contact-notes']['port-one'], 'Updated while the helper was restarting')
  assert.equal(copies.localState.state['shipos-ai-model'], 'local-only-model:latest')
  assert.equal(copies.hostedState.state['shipos-bank-entries'].length, 2, 'restart never duplicates ledger entries')
  assert.equal(copies.hostedState.state['shipos-covenant'].people.length, portraitOptions.length + 1, 'restart and synchronization do not duplicate catalog identities')
  assert.deepEqual(reconcilePortraitContacts(copies.hostedState.state['shipos-covenant'], worldId, portraitOptions), copies.hostedState.state['shipos-covenant'])
  const publicResponse = await fetch(hostedUrl + '/api/public/flight')
  assert.equal(publicResponse.status, 200)
  assert.doesNotMatch(await publicResponse.text(), /PRIVATE_|shipos-covenant|shipos-crew-roster|shipos-bank-entries|local-only-model|hosted-only-model/)
  assert.equal((await fetch(hostedUrl + '/api/state')).status, 401)
})
