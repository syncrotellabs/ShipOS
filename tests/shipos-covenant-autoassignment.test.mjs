import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createCovenantState } from '../src/covenant.ts'
import { autoAssignCovenantTravelers, covenantBedReservations } from '../src/covenantBridge.ts'
import { withCrewOverflowAvailability } from '../src/quarters.ts'
import { createShipOsServer, validateState } from '../runtime/server.mjs'

const worldId = 'auto-berth-world', shipId = 'se-100', now = Date.now()
const bed = (id, extra = {}) => ({ id, gridId: shipId, gridName: 'Wayfarer', name: id, definitionId: 'InsetBed', x: 0, y: 0, z: 0, functional: true, integrity: 1, ...extra })
const assignment = (id, designation, extra = {}) => ({ worldId, shipId, bed: bed(id), label: `Cabin ${id}`, designation, ...extra })
const person = (id, extra = {}) => ({ id, name: id, passengerId: `file-${id}`, source: 'authored', specialty: 'Traveler', qualifications: [], biography: '', rate: 0, employment: 'unavailable', hireTerm: 'voyage', history: [], ...extra })
function fixture() {
  const people = [person('p1', { specialty: 'Patient' }), person('p2', { specialty: 'Patient' }), person('g1'), person('g2')]
  const state = { ...createCovenantState(), people, vessel: { id: shipId, worldId, name: 'Wayfarer', captain: 'Captain', homePort: '', available: true, services: ['passenger', 'medical'], cargoCapacityKg: 0 } }
  const passengers = people.map(item => ({ id: item.passengerId, name: item.name, jobId: 'holding', manifestId: item.id, origin: '', destination: '', cabin: '', fare: 0, status: 'Prospect', clearance: '', risk: '', baggageKg: 0, contact: '', medical: '', notes: '', createdAt: now }))
  const quarters = { sections: [{ id: 'deck', worldId, shipId, label: 'Guest deck' }], assignments: [assignment('a-crew-1', 'crew'), assignment('a-crew-2', 'crew'), assignment('z-medical', 'medical'), assignment('z-passenger', 'passenger', { sectionId: 'deck', passengerAvailable: true })] }
  const scans = [{ version: 1, shipId, shipName: 'Wayfarer', scannedAt: new Date(now).toISOString(), complete: true, beds: quarters.assignments.map(item => item.bed) }]
  return { state, passengers, quarters, scans }
}
const run = (f, changes = {}) => { const input = { ...f, ...changes }; return autoAssignCovenantTravelers(worldId, shipId, input.state, input.scans, input.quarters, input.passengers, now) }

test('auto-assignment preserves sections/designations and prioritizes patients, dedicated beds, then Crew overflow', () => {
  const f = fixture(), snapshot = structuredClone(f)
  const result = run(f)
  assert.equal(result.assigned.length, 4)
  assert.equal(result.assigned.filter(item => item.overflow).length, 2)
  const owner = id => result.quarters.assignments.find(item => item.bed.id === id)?.owner?.id
  assert.equal(owner('z-medical'), 'file-p1')
  assert.equal(owner('a-crew-1'), 'file-p2')
  assert.equal(owner('z-passenger'), 'file-g1')
  assert.equal(owner('a-crew-2'), 'file-g2')
  assert.equal(result.quarters.assignments.find(item => item.bed.id === 'z-passenger').sectionId, 'deck')
  assert.equal(result.quarters.assignments.find(item => item.bed.id === 'a-crew-1').designation, 'crew')
  assert.doesNotThrow(() => validateState({ 'shipos-covenant': f.state, 'shipos-passenger-files': f.passengers, 'shipos-quarters': result.quarters }))
  assert.deepEqual(f, snapshot)
  const repeated = run(f, { quarters: result.quarters })
  assert.equal(repeated.quarters, result.quarters)
  assert.equal(repeated.assigned.length, 0)
  assert.equal(repeated.unplaced.length, 0)
})

test('auto-assignment protects occupants, captain beds, closed overflow, and unsupported/unhealthy observations', () => {
  const f = fixture()
  for (const [label, transform] of [
    ['occupied', item => ({ ...item, owner: { kind: 'crew', id: 'missing-owner' } })],
    ['captain', item => ({ ...item, designation: 'captain' })],
    ['undesignated', item => ({ ...item, designation: undefined })],
    ['closed Crew', item => ({ ...item, designation: 'crew', passengerAvailable: false })],
    ['closed Passenger', item => ({ ...item, designation: 'passenger', passengerAvailable: false })],
  ]) {
    const quarters = { ...f.quarters, assignments: f.quarters.assignments.map(transform) }
    assert.equal(run(f, { quarters }).assigned.length, 0, label)
  }
  for (const scans of [[], f.scans.map(scan => ({ ...scan, scannedAt: new Date(now - 60000).toISOString() })), f.scans.map(scan => ({ ...scan, scannedAt: new Date(now + 5001).toISOString() })), f.scans.map(scan => ({ ...scan, beds: [] })), f.scans.map(scan => ({ ...scan, complete: false, beds: [] })), f.scans.map(scan => ({ ...scan, beds: scan.beds.map(bed => ({ ...bed, functional: false })) }))]) assert.equal(run(f, { scans }).assigned.length, 0)
  assert.equal(run(f, { quarters: { ...f.quarters, retiredShips: [{ worldId, shipId, replacementShipId: 'se-200' }] } }).assigned.length, 0)
  assert.throws(() => autoAssignCovenantTravelers('different-world', shipId, f.state, f.scans, f.quarters, f.passengers, now), /matching game world/)
  assert.equal(autoAssignCovenantTravelers(worldId, 'se-200', f.state, f.scans, f.quarters, f.passengers, now).assigned.length, 0)
})

test('alias owners, hired crew, closed travelers, and active bookings do not get second berths', () => {
  const f = fixture()
  f.state.people[0].crewId = 'crew-p1'
  f.quarters.assignments.push(assignment('crew-p1-old', 'crew', { shipId: 'se-other', owner: { kind: 'crew', id: 'crew-p1' } }))
  f.passengers[1].status = 'Delivered'
  f.state.people[2].employment = 'hired'
  f.state.contracts.push({ status: 'accepted', personIds: ['g2'], reservedBeds: [{ bedId: 'z-passenger', personId: 'g2' }] })
  assert.equal(run(f).assigned.length, 0)
  f.state.people.push(person('extra'))
  f.passengers.push({ ...f.passengers[2], id: 'file-extra', name: 'extra' })
  const result = run(f)
  assert.equal(result.assigned.length, 1)
  assert.equal(result.assigned[0].bedId, 'a-crew-1', 'future booking protects its bed even before boarding')
  assert.equal(result.quarters.assignments.find(item => item.bed.id === 'crew-p1-old').owner.id, 'crew-p1')
})

test('limited capacity reports unplaced travelers without overwriting or partial mutation', () => {
  const f = fixture()
  f.quarters.assignments = [assignment('one', 'crew')]
  f.scans[0].beds = [bed('one')]
  const snapshot = structuredClone(f)
  const result = run(f)
  assert.deepEqual(result.assigned.map(item => item.personId), ['p1'])
  assert.equal(result.unplaced.length, 3)
  assert.deepEqual(f, snapshot)
})

test('booking display is derived, world-scoped and releases on completion or cancellation', () => {
  const f = fixture()
  f.state.contracts = ['accepted', 'aboard', 'completed', 'cancelled', 'offered'].map((status, index) => ({ id: `booking-${index}`, status, personIds: ['p1', 'g1'], medicalBeds: 1, originName: 'A', destinationName: 'B', reservedBeds: [{ bedId: 'z-medical', personId: 'p1' }, { bedId: 'z-passenger', personId: 'g1' }] }))
  const snapshot = structuredClone(f)
  const result = covenantBedReservations(worldId, f.state)
  assert.equal(result.length, 4)
  assert.deepEqual(result[0].owner, { kind: 'passenger', id: 'file-p1' })
  assert.equal(result[0].patient, true)
  assert.equal(result[1].patient, false)
  assert.equal(result[0].route, 'A → B')
  assert.deepEqual(covenantBedReservations('another-world', f.state), [])
  assert.deepEqual(f, snapshot)
})

test('Crew overflow checkbox preserves Crew designation and refuses to displace an owner', () => {
  const saved = assignment('crew', 'crew')
  assert.deepEqual(withCrewOverflowAvailability(saved, false), { ...saved, passengerAvailable: false })
  assert.deepEqual(withCrewOverflowAvailability(saved, true), { ...saved, passengerAvailable: true })
  assert.throws(() => withCrewOverflowAvailability({ ...saved, owner: { kind: 'crew', id: 'captain' } }, true), /already has an owner/)
  assert.throws(() => withCrewOverflowAvailability({ ...saved, designation: 'captain' }, true), /Choose a Crew bed/)
})

test('auto-assigned travelers persist atomically with revision conflict protection', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'shipos-auto-berth-'))
  const app = await createShipOsServer({ dataDir, port: 0, watchFile: '', networkAddresses: () => [] })
  t.after(async () => { await app.close(); await rm(dataDir, { recursive: true }) })
  const session = await fetch(app.url + '/api/session'), cookie = session.headers.get('set-cookie').split(';')[0]
  const request = body => fetch(app.url + '/api/state', { headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' } : {}) }, ...(body ? { method: 'PUT', body: JSON.stringify(body) } : {}) })
  const initial = await (await request()).json(), f = fixture(), result = run(f)
  const body = { worldId: initial.worldId, expectedRevision: initial.revision, state: { 'shipos-covenant': f.state, 'shipos-passenger-files': f.passengers, 'shipos-quarters': result.quarters } }
  const response = await request(body)
  assert.equal(response.status, 200, await response.text())
  assert.equal((await request(body)).status, 409)
  const saved = await (await request()).json()
  assert.deepEqual(saved.state['shipos-quarters'], result.quarters)
  assert.deepEqual(saved.state['shipos-passenger-files'], f.passengers)
})
