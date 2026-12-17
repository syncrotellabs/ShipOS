import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createCovenantState, reconcilePeople, generateBoard, acceptContract, transitionContract, covenantPersonRelationships } from '../src/covenant.ts'
import { bridgeCovenantRecords, covenantBeds, reconcileCrewEdit } from '../src/covenantBridge.ts'
import { createShipOsServer, validateState } from '../runtime/server.mjs'
import { publicFlightSnapshot } from '../hosted/public-flight.mjs'

const stamp = Date.now()
const crew = [{ id: 'ada', name: 'Ada', role: 'Doctor', shift: 'Watch 2', clearance: 'Captain', employment: 'hired', status: 'On medical watch', credentials: ['Medical doctor'], rateMonthly: 1200, notes: 'Preserve these medical notes', npcRole: 'CREW', npcModel: 'Default_Astronaut', suitColor: '#aabbcc' }]
const passenger = { id: 'old-passenger', name: 'Rhea', jobId: 'old-job', manifestId: 'old-manifest', origin: 'A', destination: 'B', cabin: 'cabin', fare: 123, status: 'Delivered', clearance: 'Checked', risk: 'Low', baggageKg: 20, contact: 'private-contact', medical: 'Keep patient history', notes: 'Repeat traveler', createdAt: stamp }
const registered = () => ({ ...createCovenantState(), vessel: { id: 'se-100', worldId: 'covenant-world', name: 'Wayfarer', captain: 'Captain Test', homePort: 'A', services: ['passenger', 'medical', 'freight'], available: true, cargoCapacityKg: 10000 }, stops: [{ id: 'a', name: 'A', x: 0, y: 0, z: 0, dwellMinutes: 0 }, { id: 'b', name: 'B', x: 1000, y: 200, z: 0, dwellMinutes: 15 }] })

test('registering and browsing do not rewrite legacy crew or passenger records', () => {
  const state = reconcilePeople(registered(), crew, [passenger])
  const result = bridgeCovenantRecords(state, crew, [passenger], state)
  assert.deepEqual(result.crew, crew)
  assert.deepEqual(result.passengers, [passenger])
  assert.equal(result.state.people.length, 2)
  assert.doesNotThrow(() => validateState({ 'shipos-covenant': result.state, 'shipos-crew-roster': result.crew, 'shipos-passenger-files': result.passengers }))
})

test('hired contacts keep canonical identity, game parameters, and old operational fields', () => {
  const before = reconcilePeople(registered(), crew, [])
  const edited = { ...before, people: before.people.map(person => ({ ...person, name: 'Dr Ada', biography: 'Updated biography', hireTerm: 'voyage', rate: 550 })) }
  const result = bridgeCovenantRecords(edited, crew, [], before)
  assert.equal(result.crew.length, 1)
  assert.equal(result.crew[0].id, 'ada')
  assert.equal(result.crew[0].name, 'Dr Ada')
  assert.equal(result.crew[0].clearance, 'Captain')
  assert.equal(result.crew[0].status, 'On medical watch')
  assert.equal(result.crew[0].shift, 'Watch 2')
  assert.equal(result.crew[0].rateMonthly, 0, 'per-voyage rates must not count as recurring payroll')
  assert.equal(result.state.people[0].rate, 550)
  assert.equal(result.crew[0].suitColor, '#aabbcc')
})

test('accepted travelers bridge once and delivery preserves profile and ledger-only fare semantics', () => {
  let state = generateBoard(registered(), stamp)
  const offer = state.contracts.find(item => item.family === 'passenger' && item.personIds.length === 1)
  const before = state
  state = acceptContract(state, offer.id, [{ id: 'bed-1', designation: 'passenger', confirmed: true, functional: true }], stamp + 1)
  let result = bridgeCovenantRecords(state, [], [], before)
  assert.equal(result.passengers.length, 1)
  assert.equal(result.passengers[0].fare, 0)
  assert.equal(result.passengers[0].status, 'Booked')
  assert.equal(result.passengers[0].cabin, 'bed-1')
  assert.equal(reconcilePeople(result.state, result.crew, result.passengers).people.length, result.state.people.length)
  const linked = result.state
  state = transitionContract(transitionContract(linked, offer.id, 'aboard', stamp + 2), offer.id, 'completed', stamp + 3)
  result = bridgeCovenantRecords(state, result.crew, result.passengers, linked)
  assert.equal(result.passengers.length, 1)
  assert.equal(result.passengers[0].status, 'Delivered')
  assert.equal(result.state.contracts.find(item => item.id === offer.id).settledAt, undefined)
  assert.doesNotThrow(() => validateState(JSON.parse(JSON.stringify({ 'shipos-covenant': result.state, 'shipos-passenger-files': result.passengers }))))
})

test('medical berths mark only allocated patients, not escorts, and preserve existing medical notes', () => {
  const generated = generateBoard(reconcilePeople(registered(), crew, []), stamp)
  const offer = generated.contracts.find(item => item.personIds.length === 3)
  const before = { ...generated, contracts: generated.contracts.map(item => item.id === offer.id ? { ...item, medicalBeds: 1, requiredSpecialty: 'doctor' } : item) }
  const accepted = acceptContract(before, offer.id, [
    { id: 'medical-1', designation: 'medical', confirmed: true, functional: true },
    { id: 'passenger-1', designation: 'passenger', confirmed: true, functional: true },
    { id: 'passenger-2', designation: 'passenger', confirmed: true, functional: true },
  ], stamp + 1)
  const bridged = bridgeCovenantRecords(accepted, crew, [], before)
  const patient = bridged.state.people.find(person => person.id === offer.personIds[0])
  const escorts = offer.personIds.slice(1).map(id => bridged.state.people.find(person => person.id === id))
  assert.equal(covenantPersonRelationships(bridged.state, patient, bridged.passengers).patient, true)
  for (const escort of escorts) {
    assert.equal(bridged.passengers.find(file => file.id === escort.passengerId).medical, '')
    assert.equal(covenantPersonRelationships(bridged.state, escort, bridged.passengers).patient, false)
  }
  const notes = 'Existing allergy and medication review; keep this history.'
  const files = bridged.passengers.map(file => file.id === escorts[0].passengerId ? { ...file, medical: notes } : file)
  const boarded = transitionContract(bridged.state, offer.id, 'aboard', stamp + 2)
  const updated = bridgeCovenantRecords(boarded, bridged.crew, files, bridged.state)
  assert.equal(updated.passengers.find(file => file.id === escorts[0].passengerId).medical, notes)
  assert.equal(covenantPersonRelationships(updated.state, escorts[0], updated.passengers).patient, true)
  assert.equal(covenantPersonRelationships(updated.state, escorts[1], updated.passengers).patient, false)
})

test('capacity is ship/world scoped, freshness bounded, and absent owner records still reserve beds', () => {
  const bed = { id: 'bed-1', gridId: 'se-100', gridName: 'Wayfarer', name: 'Bed', definitionId: 'Bed', x: 0, y: 0, z: 0, functional: true, integrity: 1 }
  const scan = { version: 1, shipId: 'se-100', shipName: 'Wayfarer', scannedAt: new Date(stamp).toISOString(), complete: true, beds: [bed] }
  const quarters = { sections: [], assignments: [{ worldId: 'covenant-world', shipId: 'se-100', bed, label: 'P1', designation: 'passenger', owner: { kind: 'crew', id: 'deleted-profile' } }] }
  const state = registered()
  assert.equal(covenantBeds('covenant-world', state, [scan], quarters, stamp)[0].confirmed, true)
  assert.match(covenantBeds('covenant-world', state, [scan], quarters, stamp)[0].ownerPersonId, /deleted-profile/)
  assert.equal(covenantBeds('covenant-world', state, [scan], quarters, stamp + 60001)[0].confirmed, false)
  assert.equal(covenantBeds('covenant-world', state, [], quarters, stamp)[0].confirmed, false)
  assert.deepEqual(covenantBeds('other-world', state, [scan], quarters, stamp), [])
  assert.deepEqual(covenantBeds('covenant-world', { ...state, vessel: { ...state.vessel, id: 'se-200' } }, [scan], quarters, stamp), [])
})

test('unrelated profile edits never truncate oversized legacy originals', () => {
  const large = [{ ...crew[0], name: 'A'.repeat(200), notes: 'N'.repeat(5000), credentials: Array.from({ length: 50 }, (_, index) => `Qualification ${index}`) }]
  const before = reconcilePeople(registered(), large, [])
  assert.equal(before.people[0].name.length, 120)
  const changed = { ...before, people: before.people.map(person => ({ ...person, specialty: 'Physician' })) }
  const result = bridgeCovenantRecords(changed, large, [], before)
  assert.equal(result.crew[0].name, large[0].name)
  assert.equal(result.crew[0].notes, large[0].notes)
  assert.deepEqual(result.crew[0].credentials, large[0].credentials)
  assert.equal(result.crew[0].role, 'Physician')
})

test('legacy edits cannot remove the last required doctor or leave an invalid autosave', () => {
  let before = generateBoard(reconcilePeople(registered(), crew, []), stamp)
  const medical = before.contracts.find(contract => contract.templateId === 'medical-transfer') || before.contracts.find(contract => contract.medicalBeds === 1)
  before = acceptContract(before, medical.id, [{ id: 'med-1', designation: 'medical', functional: true, confirmed: true }], stamp + 1)
  const snapshot = JSON.stringify(before)
  assert.throws(() => reconcileCrewEdit(before, crew, [{ ...crew[0], role: 'Pilot', credentials: [] }]), /requires a hired doctor/)
  assert.equal(JSON.stringify(before), snapshot)
  assert.equal(reconcileCrewEdit(before, crew, [{ ...crew[0], name: 'Doctor Ada' }]).people.find(person => person.crewId === 'ada').name, 'Doctor Ada')
})

test('Covenant state persists, backs up, rejects invalid edits and does not leak to public projection', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'shipos-covenant-integration-'))
  const app = await createShipOsServer({ dataDir, port: 0, watchFile: '', networkAddresses: () => [] })
  t.after(async () => { await app.close(); await rm(dataDir, { recursive: true }) })
  const session = await fetch(app.url + '/api/session')
  const cookie = session.headers.get('set-cookie').split(';')[0]
  const request = (route, body) => fetch(app.url + route, { headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' } : {}) }, ...(body ? { method: 'PUT', body: JSON.stringify(body) } : {}) })
  const current = await (await request('/api/state')).json()
  const state = generateBoard(registered(), stamp)
  const body = { worldId: current.worldId, expectedRevision: current.revision, state: { 'shipos-covenant': state } }
  assert.equal((await request('/api/state', body)).status, 200)
  assert.equal((await request('/api/state', body)).status, 409)
  const saved = await (await request('/api/state')).json()
  assert.deepEqual(saved.state['shipos-covenant'], state)
  const invalid = { ...state, people: [...state.people, state.people[0]] }
  assert.equal((await request('/api/state', { ...body, expectedRevision: saved.revision, state: { 'shipos-covenant': invalid } })).status, 400)
  assert.deepEqual((await (await request('/api/admin/backup')).json()).state['shipos-covenant'], state)
  const packet = { stamp: new Date().toISOString(), ship: 'Public Wayfarer', x: 1, y: 2, z: 3, covenant: state }
  const publicView = publicFlightSnapshot(packet, null, packet.stamp)
  assert.doesNotMatch(JSON.stringify(publicView), /covenant|biography|qualifications|medicalBeds|personIds/)
})
