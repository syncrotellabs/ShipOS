import assert from 'node:assert/strict'
import test from 'node:test'
import { COVENANT_LIMITS, createCovenantState, reconcilePeople, reconcilePortraitContacts, covenantPersonRelationships, personQualifies, validateCovenantState, acceptContract, transitionContract } from '../src/covenant.ts'
import { bridgeCovenantRecords, recordCovenantTraveler } from '../src/covenantBridge.ts'
import { quartersPeople } from '../src/quarters.ts'
import { portraitOptions, portraitSheetConfigs, portraitOptionForId, portraitBackgroundStyle } from '../src/portraitCatalog.ts'
import { validateState } from '../runtime/server.mjs'

const worldId = 'catalog-world-01'
const hydrate = state => reconcilePortraitContacts(state, worldId, portraitOptions)
const profile = (id, overrides = {}) => ({ id, name: 'Existing contact', source: 'authored', specialty: 'Traveler', qualifications: [], biography: 'Captain’s original biography.', rate: 400, employment: 'unavailable', hireTerm: 'voyage', history: [], ...overrides })
const passenger = (id, overrides = {}) => ({ id, name: 'Existing traveler', jobId: 'job-holding', manifestId: 'OLD-1', origin: 'Old port', destination: 'New port', cabin: 'Bed 9', fare: 800, status: 'Boarded', clearance: 'Verified', risk: 'Low', baggageKg: 12, contact: 'Existing contact instructions', medical: '', notes: 'Do not rewrite this file.', createdAt: 123, ...overrides })

test('the shared portrait catalog preserves all seven atlases, original metadata and exact tile positions', () => {
  assert.equal(portraitSheetConfigs.length, 7)
  assert.equal(portraitOptions.length, 84)
  assert.equal(new Set(portraitOptions.map(item => item.id)).size, 84)
  for (const sheet of portraitSheetConfigs) {
    assert.equal(sheet.entries.length, 12)
    for (const [index, entry] of sheet.entries.entries()) {
      const option = portraitOptionForId(entry.id)
      assert.deepEqual(option, { ...entry, sheetUrl: sheet.url, column: index % 4, row: Math.floor(index / 4) })
      assert.deepEqual(portraitBackgroundStyle(entry.id), { backgroundImage: `url("${sheet.url}")`, backgroundPosition: `${((index % 4) / 3) * 100}% ${(Math.floor(index / 4) / 2) * 100}%` })
    }
  }
  assert.equal(portraitOptionForId('missing'), portraitOptions[0])
})

test('each catalog portrait becomes a deterministic, persistent contact without hires, bookings or game actions', () => {
  const empty = createCovenantState(), seeded = hydrate(empty)
  assert.equal(empty.people.length, 0)
  assert.equal(seeded.people.length, 84)
  assert.deepEqual(seeded, hydrate(createCovenantState()), 'two consoles seed byte-identical records')
  assert.equal(hydrate(seeded), seeded, 'repeat hydration returns the exact existing state')
  assert.deepEqual(validateCovenantState(seeded), [])
  assert.deepEqual(validateState({ 'shipos-covenant': seeded }), { 'shipos-covenant': seeded })
  for (const entry of portraitOptions) {
    const person = seeded.people.find(item => item.catalogId === entry.id)
    assert.equal(person.name, entry.contactName || entry.label)
    assert.equal(person.specialty, entry.specialty)
    assert.equal(person.portraitId, entry.id)
    assert.equal(person.catalogWorldId, worldId)
    assert.equal(person.employment, 'available')
    assert.deepEqual(person.history, [])
    assert.equal(person.crewId, undefined)
    assert.equal(person.passengerId, undefined)
  }
  const bridged = bridgeCovenantRecords(seeded, [], [], seeded)
  assert.deepEqual(bridged.crew, [])
  assert.deepEqual(bridged.passengers, [])
  assert.deepEqual(seeded.contracts, [])
})

test('catalog identities are world-bound, reject placeholder worlds, and never hydrate another vessel’s records', () => {
  const empty = createCovenantState()
  assert.equal(reconcilePortraitContacts(empty, 'unassigned-world', portraitOptions), empty)
  assert.equal(reconcilePortraitContacts(empty, 'hosted-world', portraitOptions), empty)
  assert.equal(reconcilePortraitContacts(empty, 'short', portraitOptions), empty)
  const vessel = { id: 'ship', worldId: 'another-world-01', name: 'Existing ship', captain: 'Captain', homePort: '', available: true, services: [], cargoCapacityKg: 0 }
  const foreign = { ...empty, vessel }
  assert.equal(hydrate(foreign), foreign)
  const first = hydrate(empty), other = reconcilePortraitContacts(empty, 'another-world-01', portraitOptions)
  assert.equal(first.people.some(person => other.people.some(item => item.id === person.id)), false)
})

test('existing authored and imported profiles, matching names and shared portrait choices are never merged or rewritten', () => {
  const crew = [{ id: 'old-crew', name: 'Command Red', role: 'Pilot', clearance: 'Crew', notes: 'All original notes.', portraitId: 'portrait-command-red' }]
  const passengers = [{ id: 'old-passenger', name: 'Command Red', status: 'Booked', portraitId: 'portrait-command-red', medical: 'None reported' }]
  const authored = profile('authored', { name: 'Command Red', portraitId: 'portrait-command-red' })
  const imported = reconcilePeople({ ...createCovenantState(), people: [authored] }, crew, passengers)
  const before = JSON.stringify(imported.people)
  const result = hydrate(imported)
  assert.equal(result.people.length, 86)
  assert.equal(JSON.stringify(result.people.slice(0, 3)), before)
  assert.equal(result.people.filter(person => person.name === 'Command Red').length, 3)
  assert.equal(result.people.filter(person => person.catalogId === 'portrait-command-red').length, 0)
  assert.ok(result.portraitCatalog.representedIds.includes('portrait-command-red'))
  assert.deepEqual(bridgeCovenantRecords(result, crew, passengers, imported).crew, crew)
  assert.deepEqual(bridgeCovenantRecords(result, crew, passengers, imported).passengers, passengers)
})

test('already represented portraits do not create replacements after profile edits or deletion', () => {
  const original = profile('user-original', { portraitId: 'portrait-command-red' })
  const seeded = hydrate({ ...createCovenantState(), people: [original] })
  assert.equal(seeded.people.length, 84)
  assert.deepEqual(seeded.people[0], original)
  assert.equal(seeded.people[0].catalogId, undefined, 'an image choice is not an inferred identity link')
  const edited = { ...seeded, people: seeded.people.map(item => item.id === original.id ? { ...item, portraitId: 'portrait-maker-custom' } : item) }
  assert.equal(hydrate(edited), edited)
  const deleted = { ...edited, people: edited.people.filter(item => item.id !== original.id && item.id !== seeded.people[1].id) }
  assert.equal(hydrate(deleted), deleted, 'deleting an imported or seeded contact does not resurrect it')
  assert.equal(reconcilePortraitContacts(deleted, 'another-world-01', portraitOptions), deleted, 'a receipt cannot be applied in a different world')
})

test('catalog identities fit the game bridge and berth owner protocol even with the longest world ID', () => {
  const seeded = reconcilePortraitContacts(createCovenantState(), 'w'.repeat(80), [...portraitOptions, { id: `portrait-${'x'.repeat(50)}`, label: 'Maximum contact', specialty: 'Crew' }])
  for (const person of seeded.people) {
    assert.match(`covenant-crew-${person.id}`, /^[a-zA-Z0-9_-]{8,100}$/)
    assert.match(`covenant-passenger-${person.id}`, /^[A-Za-z0-9:_-]{1,160}$/)
  }
})

test('editing a catalog contact never restores their old name, portrait, terms or history on reload', () => {
  const first = hydrate(createCovenantState())
  first.people[0] = { ...first.people[0], name: 'Captain Tessa', portraitId: 'portrait-maker-custom', biography: 'User authored text.', rate: 9999, employment: 'unavailable', history: [{ id: 'edited', at: 123, kind: 'profile', note: 'Updated by captain.' }] }
  const reloaded = JSON.parse(JSON.stringify(first))
  assert.equal(hydrate(reloaded), reloaded)
  assert.deepEqual(reloaded, first)
  const changedMetadata = portraitOptions.map(item => ({ ...item, label: 'New default name', specialty: 'New default role' }))
  assert.equal(reconcilePortraitContacts(reloaded, worldId, changedMetadata), reloaded)
})

test('catalog capacity respects existing identities, skips malformed entries, and resumes without duplicates', () => {
  const people = Array.from({ length: COVENANT_LIMITS.people - 2 }, (_, index) => profile(`existing-${index}`))
  const state = { ...createCovenantState(), people }
  const seeded = hydrate(state)
  assert.equal(seeded.people.length, COVENANT_LIMITS.people)
  assert.deepEqual(seeded.people.slice(0, people.length), people)
  assert.equal(hydrate(seeded), seeded)
  const reopened = { ...seeded, people: seeded.people.slice(2) }
  const more = hydrate(reopened)
  assert.equal(more.people.filter(person => person.catalogId).length, 4)
  assert.equal(new Set(more.people.map(person => person.id)).size, more.people.length)
  assert.equal(reconcilePortraitContacts(createCovenantState(), worldId, [{ id: 'bad-id', label: 'Bad', specialty: 'Crew' }]).people.length, 0)
  const invalid = { ...seeded, people: [seeded.people.at(-1), { ...seeded.people.at(-1), id: 'duplicate-origin' }] }
  assert.ok(validateCovenantState(invalid).some(message => /Catalog contacts/.test(message)))
})

test('catalog medical qualifications distinguish explicit doctor or surgeon profiles from medical support roles', () => {
  const state = hydrate(createCovenantState())
  assert.equal(personQualifies(state.people.find(person => person.catalogId === 'portrait-trauma-doctor'), 'doctor'), true)
  assert.equal(personQualifies(state.people.find(person => person.catalogId === 'portrait-or-surgeon'), 'doctor'), true)
  assert.equal(personQualifies(state.people.find(person => person.catalogId === 'portrait-medical-logistics'), 'doctor'), false)
  assert.equal(personQualifies(state.people.find(person => person.catalogId === 'portrait-flight-nurse'), 'doctor'), false)
  assert.equal(personQualifies(state.people.find(person => person.catalogId === 'portrait-field-pilot'), 'pilot'), true)
  assert.equal(personQualifies(state.people.find(person => person.catalogId === 'portrait-fusion-engineer'), 'engineer'), true)
  assert.equal(personQualifies(state.people.find(person => person.catalogId === 'portrait-cargo-broker'), 'pilot'), false)
})

test('people relationships derive patient status from patient slots and meaningful legacy notes, not escorts or doctors', () => {
  const patientPerson = profile('patient'), escort = profile('escort'), doctor = profile('doctor', { specialty: 'Doctor', employment: 'hired' }), legacy = profile('legacy', { passengerId: 'passenger-1' })
  const state = { ...createCovenantState(), people: [patientPerson, escort, doctor, legacy], contracts: [{ id: 'medical-job', clientId: 'escort', personIds: ['patient', 'escort'], medicalBeds: 1, status: 'accepted' }] }
  assert.equal(covenantPersonRelationships(state, patientPerson).patient, true)
  assert.equal(covenantPersonRelationships(state, escort).patient, false)
  assert.equal(covenantPersonRelationships(state, escort).client, true)
  assert.equal(covenantPersonRelationships(state, doctor).crew, true)
  assert.equal(covenantPersonRelationships(state, doctor).patient, false)
  assert.equal(covenantPersonRelationships(state, legacy, [{ id: 'passenger-1', medical: 'None reported.' }]).patient, false)
  assert.equal(covenantPersonRelationships(state, legacy, [{ id: 'passenger-1', medical: 'Requires medical transfer.' }]).patient, true)
  assert.equal(covenantPersonRelationships(state, profile('authored-patient', { specialty: 'Patient' })).patient, true)
})

test('explicit traveler registration uses one stable profile and passenger file, and is repeat-safe', () => {
  const state = hydrate(createCovenantState()), person = state.people[0]
  const result = recordCovenantTraveler(state, person, 'passenger', [], 100)
  const saved = result.state.people.find(item => item.id === person.id)
  assert.equal(saved.passengerId, `covenant-passenger-${person.id}`)
  assert.equal(saved.employment, 'available')
  assert.equal(result.passengers.length, 1)
  assert.equal(result.passengers[0].status, 'Prospect')
  assert.equal(result.passengers[0].fare, 0)
  assert.equal(result.passengers[0].portraitId, person.portraitId)
  assert.equal(result.state.contracts.length, 0)
  const again = recordCovenantTraveler(result.state, saved, 'passenger', result.passengers, 200)
  assert.equal(again.state, result.state)
  assert.equal(again.passengers, result.passengers)
  const patientResult = recordCovenantTraveler(result.state, saved, 'patient', result.passengers, 300)
  assert.equal(patientResult.state.people.length, state.people.length)
  assert.equal(patientResult.passengers.length, 1)
  assert.equal(patientResult.state.people[0].passengerId, saved.passengerId)
  assert.equal(covenantPersonRelationships(patientResult.state, patientResult.state.people[0], patientResult.passengers).patient, true)
  assert.deepEqual(validateState({ 'shipos-covenant': patientResult.state, 'shipos-passenger-files': patientResult.passengers }), { 'shipos-covenant': patientResult.state, 'shipos-passenger-files': patientResult.passengers })
})

test('patient registration preserves existing crew identity and passenger details while stale requests fail safely', () => {
  const person = profile('dual-role', { employment: 'hired', crewId: 'existing-crew', passengerId: 'existing-passenger', portraitId: 'portrait-trauma-doctor' })
  const state = { ...createCovenantState(), people: [person] }
  const files = [passenger('existing-passenger', { medical: 'None reported.', portraitId: 'portrait-maker-previous' })]
  const result = recordCovenantTraveler(state, person, 'patient', files, 100)
  assert.equal(result.state.people[0].crewId, 'existing-crew')
  assert.equal(result.state.people[0].employment, 'hired')
  assert.deepEqual({ ...result.passengers[0], medical: files[0].medical }, files[0])
  assert.match(result.passengers[0].medical, /^None reported\./)
  assert.throws(() => recordCovenantTraveler(result.state, person, 'patient', result.passengers), /contact changed/)
  const before = JSON.stringify(result)
  const duplicate = recordCovenantTraveler(result.state, result.state.people[0], 'patient', result.passengers, 200)
  assert.equal(JSON.stringify(duplicate), before)
})

function completedTraveler() {
  const person = profile('returning-person', { passengerId: 'returning-file', history: [{ id: 'old-journey:completed', at: 103, kind: 'completed', note: 'Completed old voyage.', contractId: 'old-journey' }] })
  const contract = { id: 'old-journey', family: 'passenger', templateId: 'commuter', title: 'Old voyage', description: 'Recorded transfer.', reason: 'Passenger transport.', originStopId: 'a', destinationStopId: 'b', originName: 'A', destinationName: 'B', personIds: [person.id], clientId: person.id, payout: 1000, cargoKg: 0, medicalBeds: 0, status: 'completed', createdAt: 100, acceptedAt: 101, boardedAt: 102, completedAt: 103, closedAt: 103, reservedBeds: [{ bedId: 'bed-one', personId: person.id }] }
  return {
    state: { ...createCovenantState(), vessel: { id: 'se-100', worldId, name: 'Return shuttle', captain: 'Captain', homePort: 'A', services: ['passenger'], available: true, cargoCapacityKg: 1000 }, stops: [{ id: 'a', name: 'A', x: 0, y: 0, z: 0, dwellMinutes: 0 }, { id: 'b', name: 'B', x: 1000, y: 0, z: 0, dwellMinutes: 0 }], people: [person], contracts: [contract] },
    files: [passenger('returning-file', { status: 'Delivered' })], person,
  }
}

test('explicit patient re-admission reopens the same delivered file without erasing voyage history or being undone by the bridge', () => {
  const old = completedTraveler()
  const historical = JSON.stringify(old.state.contracts)
  // Deliberately use an earlier clock: the explicit history link carries causality.
  const admitted = recordCovenantTraveler(old.state, old.person, 'patient', old.files, 50)
  assert.equal(admitted.passengers.length, 1)
  assert.equal(admitted.passengers[0].id, old.files[0].id)
  assert.equal(admitted.passengers[0].status, 'Prospect')
  assert.equal(quartersPeople([], admitted.passengers)[0].eligible, true)
  assert.deepEqual(admitted.state.people[0].history.slice(0, -1), old.person.history)
  assert.equal(JSON.stringify(admitted.state.contracts), historical)
  const bridged = bridgeCovenantRecords(admitted.state, [], admitted.passengers, old.state)
  assert.equal(bridged.passengers[0].status, 'Prospect')
  assert.equal(bridged.passengers[0].fare, old.files[0].fare)
  assert.equal(bridged.passengers[0].jobId, old.files[0].jobId)
  const repeat = recordCovenantTraveler(bridged.state, bridged.state.people[0], 'patient', bridged.passengers, 200)
  assert.equal(repeat.state, bridged.state)
  assert.equal(repeat.passengers, bridged.passengers)
  const renamed = { ...bridged.state, people: [{ ...bridged.state.people[0], name: 'Returning patient' }] }
  assert.equal(bridgeCovenantRecords(renamed, [], bridged.passengers, bridged.state).passengers[0].status, 'Prospect')
})

test('declined legacy passengers reopen explicitly while a new active contract still governs subsequent status', () => {
  const old = completedTraveler()
  const admitted = recordCovenantTraveler(old.state, old.person, 'passenger', [{ ...old.files[0], status: 'Declined' }], 150)
  assert.equal(admitted.passengers[0].status, 'Prospect')
  const offer = { ...old.state.contracts[0], id: 'new-journey', status: 'offered', createdAt: 200, reservedBeds: [] }
  for (const key of ['acceptedAt', 'boardedAt', 'completedAt', 'closedAt']) delete offer[key]
  const offered = { ...admitted.state, contracts: [...admitted.state.contracts, offer] }
  const accepted = acceptContract(offered, offer.id, [{ id: 'bed-two', designation: 'passenger', functional: true, confirmed: true }], 201)
  const booked = bridgeCovenantRecords(accepted, [], admitted.passengers, admitted.state)
  assert.equal(booked.passengers[0].status, 'Booked')
  const care = recordCovenantTraveler(booked.state, booked.state.people[0], 'patient', booked.passengers, 202)
  assert.equal(care.passengers[0].status, 'Booked', 'care registration cannot reset an active booking')
  const boarded = transitionContract(care.state, offer.id, 'aboard', 203)
  const boarding = bridgeCovenantRecords(boarded, [], care.passengers, care.state)
  assert.equal(boarding.passengers[0].status, 'Boarded')
  const delivered = transitionContract(boarding.state, offer.id, 'completed', 204)
  const delivery = bridgeCovenantRecords(delivered, [], boarding.passengers, boarding.state)
  assert.equal(delivery.passengers[0].status, 'Delivered', 'new completion supersedes the older re-admission')
  assert.equal(delivery.passengers.length, 1)
  assert.equal(delivery.state.people.length, 1)
})
