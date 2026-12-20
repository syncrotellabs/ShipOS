import assert from 'node:assert/strict'
import test from 'node:test'
import {
  COVENANT_TEMPLATES, acceptContract, bookingIssues, canEditItinerary, createCovenantState,
  generateBoard, reconcilePeople, routeLegs, transitionContract, validateCovenantState, allocateCovenantBeds, berthSupports,
} from '../src/covenant.ts'

const stop = (id, x) => ({ id, name: `Port ${id}`, x, y: 0, z: 0, dwellMinutes: 10 })
const person = (id, extra = {}) => ({ id, name: id, source: 'authored', specialty: 'Traveler', qualifications: [], biography: '', rate: 0, employment: 'unavailable', hireTerm: 'voyage', history: [], ...extra })
const bed = (id, extra = {}) => ({ id, designation: 'passenger', functional: true, confirmed: true, ...extra })
function state() {
  return { ...createCovenantState(), vessel: { id: 'ship', worldId: 'world', name: 'Covenant Test', captain: 'Captain', homePort: 'Port A', available: true, cargoCapacityKg: 3000, services: ['passenger', 'medical', 'freight', 'charter', 'assistance', 'specialist'] }, stops: [stop('A', 0), stop('B', 1000), stop('C', 3000)] }
}
function contract(id, origin = 'A', destination = 'B', extra = {}) {
  return { id, family: 'passenger', templateId: 'commuter', title: `Booking ${id}`, description: 'A passenger transfer.', reason: 'Travel along your route.', originStopId: origin, destinationStopId: destination, originName: `Port ${origin}`, destinationName: `Port ${destination}`, personIds: [id], clientId: id, payout: 1000, cargoKg: 15, medicalBeds: 0, status: 'offered', createdAt: 100, reservedBeds: [], ...extra }
}
function withContracts(...contracts) { return { ...state(), contracts, people: [...new Set(contracts.flatMap(item => [...item.personIds, item.clientId]))].map(id => person(id)) } }

test('Covenant starts empty and imports legacy IDs without merging names or overwriting edits', () => {
  const empty = createCovenantState()
  assert.deepEqual(empty, { version: 1, vessel: null, stops: [], people: [], contracts: [], boardCycle: 0 })
  const imported = reconcilePeople(empty, [{ id: '1', name: 'Alex', role: 'Engineer', clearance: 'Crew', credentials: ['Welding'], rateMonthly: 500, npcRole: 'REPAIR', suitColor: '#123456' }], [{ id: '1', name: 'Alex', status: 'Booked' }])
  assert.equal(imported.people.length, 2)
  assert.notEqual(imported.people[0].id, imported.people[1].id)
  assert.equal(imported.people[0].employment, 'hired')
  assert.equal(imported.people[0].npcRole, 'REPAIR')
  assert.equal(imported.people[1].passengerId, '1')
  const edited = { ...imported, people: imported.people.map(item => ({ ...item, biography: 'Captain edited this.' })) }
  assert.equal(reconcilePeople(edited, [{ id: '1', name: 'Changed', role: 'Pilot', clearance: 'Candidate' }], [{ id: '1', name: 'Changed', status: 'Delivered' }]), edited)
  assert.deepEqual(validateCovenantState(imported), [])
})

test('oversized legacy material produces a bounded canonical view without mutating originals', () => {
  const oversized = { id: 'long-profile', name: 'n'.repeat(200), role: 'r'.repeat(200), clearance: 'Crew', notes: 'b'.repeat(6000), credentials: Array.from({ length: 40 }, (_, index) => `${index} ${'q'.repeat(200)}`), rateMonthly: 2_000_000_000, portraitId: 'p'.repeat(250), suitColor: 'red' }
  const empty = { id: 'empty', name: ' \u0001 ', role: '', clearance: 'Candidate', notes: '', credentials: ['', '\u0001'] }
  const passenger = { id: 'legacy-passenger', name: 'p'.repeat(180), notes: 'bio'.repeat(2000), status: 'Delivered' }
  const snapshot = JSON.stringify([oversized, empty, passenger])
  const imported = reconcilePeople(createCovenantState(), [oversized, empty], [passenger])
  assert.deepEqual(validateCovenantState(imported), [])
  assert.equal(imported.people[0].name.length, 120)
  assert.equal(imported.people[0].specialty.length, 120)
  assert.equal(imported.people[0].biography.length, 4000)
  assert.equal(imported.people[0].qualifications.length, 32)
  assert.ok(imported.people[0].qualifications.every(item => item.length <= 120))
  assert.equal(imported.people[1].name, 'Unnamed crew contact')
  assert.equal(imported.people[1].specialty, 'Crew')
  assert.equal(imported.people[0].crewId, oversized.id)
  assert.equal(imported.people[2].passengerId, passenger.id)
  assert.equal(JSON.stringify([oversized, empty, passenger]), snapshot)
})

test('large legacy registries stop at the import limit without throwing during render or corrupting IDs', () => {
  const legacy = Array.from({ length: 2002 }, (_, index) => ({ id: `legacy-${index}`, name: `Crew ${index}`, role: 'Crew', clearance: 'Candidate' }))
  const imported = reconcilePeople(createCovenantState(), legacy, [])
  assert.equal(imported.people.length, 2000)
  assert.deepEqual(validateCovenantState(imported), [])
  assert.equal(reconcilePeople(imported, legacy, []), imported)
  assert.equal(legacy.length, 2002)
  const longId = { ...legacy[0], id: 'i'.repeat(200) }
  const malformedId = { ...legacy[0], id: 'i'.repeat(201) }
  const bounded = reconcilePeople(createCovenantState(), [longId, malformedId], [])
  assert.equal(bounded.people.length, 1)
  assert.equal(bounded.people[0].crewId, longId.id)
  assert.ok(bounded.people[0].id.length <= 200)
  assert.deepEqual(validateCovenantState(bounded), [])
})

test('explicit board generation is deterministic, route-derived, finite, and labels simulated profiles', () => {
  const generated = generateBoard(state(), 1000)
  assert.deepEqual(generated, generateBoard(state(), 1000))
  assert.equal(generated.contracts.length, COVENANT_TEMPLATES.length)
  assert.equal(new Set(generated.contracts.map(item => item.family)).size, 6)
  assert.equal(generated.boardCycle, 1)
  assert.ok(generated.contracts.every(item => generated.stops.findIndex(stop => stop.id === item.originStopId) < generated.stops.findIndex(stop => stop.id === item.destinationStopId)))
  assert.ok(generated.people.every(item => item.source === 'generated' && /simulation contact/.test(item.biography)))
  assert.ok(generated.people.some(item => item.specialty === 'Doctor' && item.employment === 'available'))
  assert.ok(generated.contracts.every(item => !('settledAt' in item)))
  assert.deepEqual(validateCovenantState(generated), [])
  assert.deepEqual(JSON.parse(JSON.stringify(generated)), generated)
})

test('board refresh retains contacts, closes only open offers and never replaces accepted bookings', () => {
  const generated = generateBoard(state(), 1000)
  const freight = generated.contracts.find(item => item.templateId === 'parcel')
  const accepted = acceptContract(generated, freight.id, [], 1100)
  const refreshed = generateBoard(accepted, 1200)
  assert.equal(refreshed.contracts.find(item => item.id === freight.id).status, 'accepted')
  assert.ok(generated.contracts.filter(item => item.id !== freight.id).every(item => refreshed.contracts.find(next => next.id === item.id).status === 'declined'))
  assert.ok(generated.people.every(item => refreshed.people.some(next => next.id === item.id)))
  assert.equal(refreshed.people.filter(item => item.specialty === 'Doctor').length, 1)
  assert.deepEqual(validateCovenantState(refreshed), [])
  const freightOnly = generateBoard({ ...state(), vessel: { ...state().vessel, services: ['freight'] } }, 1000)
  assert.ok(freightOnly.contracts.every(item => item.family === 'freight'))
  assert.throws(() => generateBoard(createCovenantState()), /Register/)
  assert.throws(() => generateBoard({ ...state(), stops: [] }), /two itinerary stops/)
  assert.throws(() => generateBoard({ ...state(), vessel: { ...state().vessel, available: false } }), /available/)
})

test('returning clients retain identity, biography and voyage history without appearing in two fresh offers', () => {
  const initial = { ...state(), vessel: { ...state().vessel, services: ['freight'] }, people: [person('authored-client', { source: 'authored', specialty: 'Researcher', biography: 'A long-standing client.', locationStopId: 'A' }), person('hired-doctor', { specialty: 'Doctor', employment: 'hired', locationStopId: 'A' })] }
  const firstBoard = generateBoard(initial, 1000)
  const first = firstBoard.contracts.find(item => item.clientId === 'authored-client')
  assert.ok(first)
  const complete = transitionContract(transitionContract(acceptContract(firstBoard, first.id, [], 1100), first.id, 'aboard', 1200), first.id, 'completed', 1300)
  assert.equal(complete.people.find(item => item.id === 'authored-client').locationStopId, 'A', 'Freight clients do not travel with their cargo')
  const repeated = generateBoard(complete, 1400)
  const client = repeated.people.find(item => item.id === 'authored-client')
  assert.equal(client.biography, 'A long-standing client.')
  assert.equal(client.history.length, 3)
  assert.ok(repeated.contracts.some(item => item.status === 'offered' && item.clientId === client.id))
  const offerPeople = repeated.contracts.filter(item => item.status === 'offered').flatMap(item => [...new Set([...item.personIds, item.clientId])])
  assert.equal(new Set(offerPeople).size, offerPeople.length)
  assert.ok(!offerPeople.includes('hired-doctor'))
  assert.deepEqual(validateCovenantState(repeated), [])
})

test('berths can be reused after a stop but not on overlapping voyage legs', () => {
  const first = contract('first'), later = contract('later', 'B', 'C'), overlap = contract('overlap', 'A', 'C')
  const booked = acceptContract(withContracts(first, later, overlap), first.id, [bed('b1')], 1000)
  assert.deepEqual(bookingIssues(booked, later, [bed('b1')]), [])
  assert.match(bookingIssues(booked, overlap, [bed('b1')]).join(' '), /Passenger bed/)
  const both = acceptContract(booked, later.id, [bed('b1')], 1100)
  assert.deepEqual(both.contracts.filter(item => item.status === 'accepted').map(item => item.reservedBeds[0].bedId), ['b1', 'b1'])
  assert.deepEqual(validateCovenantState(both), [])
  assert.equal(canEditItinerary(both), false)
  assert.deepEqual(routeLegs(both, [bed('b1')]).map(item => [item.passengers, item.cargoKg, item.passengerCapacity]), [[1, 15, 1], [1, 15, 1]])
})

test('static crew reservations, unconfirmed scans, damaged beds, and wrong bed designations cannot be sold', () => {
  const offer = contract('guest'), initial = withContracts(offer)
  for (const unsuitable of [bed('b', { ownerPersonId: 'crew:captain' }), bed('b', { confirmed: false }), bed('b', { functional: false }), bed('b', { designation: 'crew', passengerAvailable: false }), bed('b', { designation: 'crew', ownerPersonId: 'crew:captain' }), bed('b', { designation: 'captain' }), bed('b', { designation: 'medical' }), bed('b', { designation: '' })]) {
    assert.match(bookingIssues(initial, offer, [unsuitable]).join(' '), /Passenger bed/)
    assert.throws(() => acceptContract(initial, offer.id, [unsuitable]), /Passenger bed/)
  }
  assert.deepEqual(bookingIssues(initial, offer, [bed('b', { ownerPersonId: 'guest' })]), [])
})

test('dedicated berths precede Crew overflow; patients take shared overflow first', () => {
  const requests = [{ personId: 'guest', designation: 'passenger' }, { personId: 'patient', designation: 'medical' }]
  const beds = [bed('a-crew', { designation: 'crew' }), bed('z-passenger'), bed('z-medical', { designation: 'medical' })]
  assert.deepEqual(allocateCovenantBeds(requests, beds), [{ personId: 'guest', bedId: 'z-passenger' }, { personId: 'patient', bedId: 'z-medical' }])
  assert.deepEqual(allocateCovenantBeds(requests, beds.slice(0, 1)), [{ personId: 'patient', bedId: 'a-crew' }])
  assert.deepEqual(allocateCovenantBeds(requests, beds, new Set(['a-crew', 'z-medical'])), [{ personId: 'guest', bedId: 'z-passenger' }])
  assert.deepEqual(allocateCovenantBeds(requests, [bed('owned-broken', { ownerPersonId: 'guest', functional: false }), bed('free')]), [], 'never give a second berth to someone who already owns a broken bed')
  assert.equal(berthSupports(bed('crew', { designation: 'crew', passengerAvailable: false }), 'medical'), false)
  assert.equal(berthSupports(bed('crew', { designation: 'crew', passengerAvailable: false }), 'medical', true), true, 'closing overflow does not invalidate a saved booking')
})

test('Crew overflow is shared across medical/passenger bookings and reusable only after drop-off', () => {
  const patient = contract('patient', 'A', 'B', { family: 'medical', medicalBeds: 1, requiredSpecialty: 'doctor' })
  const guest = contract('guest', 'A', 'C'), later = contract('later', 'B', 'C')
  const initial = withContracts(patient, guest, later)
  const bunks = [bed('crew-bunk', { designation: 'crew' })]
  assert.throws(() => acceptContract(initial, patient.id, bunks), /qualified doctor/)
  initial.people.push(person('doctor', { specialty: 'Doctor', employment: 'hired' }))
  const accepted = acceptContract(initial, patient.id, bunks)
  assert.throws(() => acceptContract(accepted, guest.id, bunks), /Passenger bed/)
  const both = acceptContract(accepted, later.id, bunks)
  assert.deepEqual(validateCovenantState(both), [])
  assert.deepEqual(routeLegs(both, bunks).map(leg => [leg.passengerCapacity, leg.medicalCapacity, leg.crewOverflowCapacity, leg.passengerOverflow, leg.medicalOverflow]), [[0, 0, 1, 0, 1], [0, 0, 1, 1, 0]])
  const closed = bunks.map(bunk => ({ ...bunk, passengerAvailable: false }))
  assert.equal(routeLegs(both, closed)[0].crewOverflowCapacity, 1)
})

test('medical work requires individual medical beds and a hired qualified doctor', () => {
  const offer = contract('patient', 'A', 'B', { family: 'medical', medicalBeds: 1, requiredSpecialty: 'doctor' })
  const initial = withContracts(offer)
  assert.match(bookingIssues(initial, offer, [bed('sickbay', { designation: 'medical' })]).join(' '), /qualified doctor/)
  const supportOnly = { ...initial, people: [...initial.people, person('support', { specialty: 'Medical / Science', qualifications: ['Clinical sample handling'], employment: 'hired' })] }
  assert.match(bookingIssues(supportOnly, offer, [bed('sickbay', { designation: 'medical' })]).join(' '), /Doctor-qualified contact.*medical support alone/)
  const doctor = person('doctor', { specialty: 'Doctor', qualifications: ['Medical doctor'], employment: 'hired' })
  const staffed = { ...initial, people: [...initial.people, doctor] }
  for (const passengerAvailable of [undefined, false, true]) {
    assert.deepEqual(bookingIssues(staffed, offer, [bed('sickbay', { designation: 'medical', passengerAvailable })]), [], 'Medical beds do not need the ordinary passenger toggle')
  }
  assert.match(bookingIssues({ ...initial, people: [...initial.people, { ...doctor, employment: 'available' }] }, offer, [bed('sickbay', { designation: 'medical' })]).join(' '), /qualified doctor/)
  assert.match(bookingIssues(staffed, offer, [bed('ordinary')]).join(' '), /Medical bed/)
  const accepted = acceptContract(staffed, offer.id, [bed('sickbay', { designation: 'medical' })], 1000)
  assert.deepEqual(validateCovenantState(accepted), [])
  assert.match(validateCovenantState({ ...accepted, people: accepted.people.map(item => item.id === 'doctor' ? { ...item, employment: 'available' } : item) }).join(' '), /requires a hired doctor/)
  const engineerOnly = { ...staffed, people: staffed.people.map(item => item.id === 'doctor' ? { ...item, specialty: 'Engineer', qualifications: ['Welding'] } : item) }
  assert.match(bookingIssues(engineerOnly, offer, [bed('sickbay', { designation: 'medical' })]).join(' '), /doctor/)
})

test('cargo reservations apply to each leg and release after delivery, not by double-counting disjoint legs', () => {
  const first = contract('first', 'A', 'B', { family: 'freight', personIds: [], cargoKg: 2000 })
  const later = contract('later', 'B', 'C', { family: 'freight', personIds: [], cargoKg: 2000 })
  const overlap = contract('overlap', 'A', 'C', { family: 'freight', personIds: [], cargoKg: 2000 })
  const booked = acceptContract(withContracts(first, later, overlap), first.id, [], 1000)
  assert.deepEqual(bookingIssues(booked, later, []), [])
  assert.match(bookingIssues(booked, overlap, []).join(' '), /cargo capacity/)
  const finished = transitionContract(transitionContract(booked, first.id, 'aboard', 1100), first.id, 'completed', 1200)
  assert.deepEqual(bookingIssues(finished, overlap, []), [])
})

test('one individual cannot hold overlapping passenger bookings or be sold as hired crew', () => {
  const first = contract('first'), second = contract('second', 'A', 'C', { personIds: ['first'] })
  const booked = acceptContract(withContracts(first, second), first.id, [bed('b1'), bed('b2')], 1000)
  assert.match(bookingIssues(booked, second, [bed('b1'), bed('b2')]).join(' '), /overlapping booking/)
  const hired = { ...withContracts(first), people: [person('first', { employment: 'hired' })] }
  assert.match(bookingIssues(hired, first, [bed('b1')]).join(' '), /Hired crew/)
})

test('captain-confirmed lifecycle is idempotent, retains history and never settles payment implicitly', () => {
  const offer = contract('guest'), accepted = acceptContract(withContracts(offer), offer.id, [bed('b1')], 1000)
  assert.equal(acceptContract(accepted, offer.id, [], 2000), accepted)
  assert.throws(() => transitionContract(accepted, offer.id, 'completed', 1100), /Cannot change/)
  const aboard = transitionContract(accepted, offer.id, 'aboard', 1100)
  const completed = transitionContract(aboard, offer.id, 'completed', 1200)
  assert.equal(transitionContract(completed, offer.id, 'completed', 1300), completed)
  assert.equal(completed.contracts[0].settledAt, undefined)
  assert.equal(completed.people[0].history.length, 3)
  assert.equal(completed.people[0].locationStopId, 'B')
  assert.equal(canEditItinerary(completed), true)
  assert.deepEqual(validateCovenantState({ ...completed, stops: [stop('D', 0), stop('E', 100)] }), [])
  assert.throws(() => transitionContract(completed, offer.id, 'aboard', 1300), /Cannot change/)
})

test('semantic validation rejects invalid numerical values, broken references, overlap and malformed settlement', () => {
  const offer = contract('guest'), initial = withContracts(offer)
  assert.deepEqual(validateCovenantState(initial), [])
  assert.ok(validateCovenantState({ ...initial, stops: [stop('A', NaN), stop('B', Infinity)] }).length)
  assert.match(validateCovenantState({ ...initial, people: [] }).join(' '), /profile/)
  assert.match(validateCovenantState({ ...initial, contracts: [{ ...offer, settledAt: 1000 }] }).join(' '), /Only completed/)
  assert.match(validateCovenantState({ ...initial, stops: [stop('A', 0), stop('A', 1)] }).join(' '), /unique IDs/)
  const accepted = acceptContract(initial, offer.id, [bed('b1')], 1000)
  assert.match(validateCovenantState({ ...accepted, stops: [...accepted.stops].reverse() }).join(' '), /original ordered itinerary/)
  const additional = { ...contract('other'), status: 'accepted', acceptedAt: 1000, reservedBeds: [{ bedId: 'b1', personId: 'other' }] }
  assert.match(validateCovenantState({ ...accepted, people: [...accepted.people, person('other')], contracts: [...accepted.contracts, additional] }).join(' '), /bed cannot be reserved/)
  assert.throws(() => generateBoard(initial, NaN), /timestamp/)
})
