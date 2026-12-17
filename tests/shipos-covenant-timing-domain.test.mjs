import assert from 'node:assert/strict'
import test from 'node:test'
import {
  COVENANT_LIMITS, acceptContract, canEditItinerary, createCovenantState,
  setCruisePlan, setStopDuration, validateCovenantState,
} from '../src/covenant.ts'

const stop = (id, minutes = 10) => ({ id, name: `Port ${id}`, x: id === 'A' ? 0 : 1000, y: 0, z: 0, dwellMinutes: minutes })
const withStops = () => ({ ...createCovenantState(), stops: [stop('A'), stop('B')] })

function activeVoyage() {
  const person = { id: 'traveler', name: 'Avery', source: 'authored', specialty: 'Traveler', qualifications: [], biography: '', rate: 0, employment: 'unavailable', hireTerm: 'voyage', history: [] }
  const contract = { id: 'booking', family: 'passenger', templateId: 'commuter', title: 'Passenger passage', description: 'One passenger transfer.', reason: 'Travel along the route.', originStopId: 'A', destinationStopId: 'B', originName: 'Port A', destinationName: 'Port B', personIds: [person.id], clientId: person.id, payout: 1000, cargoKg: 15, medicalBeds: 0, status: 'offered', createdAt: 100, reservedBeds: [] }
  const initial = { ...withStops(), vessel: { id: 'ship', worldId: 'world', name: 'Test ship', captain: 'Captain', homePort: 'Port A', available: true, cargoCapacityKg: 3000, services: ['passenger'] }, people: [person], contracts: [contract] }
  return acceptContract(initial, contract.id, [{ id: 'berth-1', designation: 'passenger', functional: true, confirmed: true }], 1000)
}

test('legacy state stays unchanged and accepts absent cruise plans, fractional and zero stop durations', () => {
  const state = createCovenantState()
  assert.equal(Object.hasOwn(state, 'cruisePlan'), false)
  assert.deepEqual(validateCovenantState(state), [])
  assert.deepEqual(validateCovenantState({ ...state, stops: [stop('A', 0), stop('B', 0.25)] }), [])
  assert.equal(COVENANT_LIMITS.durationMinutes, 365 * 24 * 60)
})

test('cruise duration can be planned before registering a ship or choosing any stops', () => {
  const original = createCovenantState()
  for (const plan of [
    { mode: 'open', unit: 'hours' },
    { mode: 'target', unit: 'days', minMinutes: 3 * 24 * 60 },
    { mode: 'range', unit: 'days', minMinutes: 3 * 24 * 60, maxMinutes: 7 * 24 * 60 },
  ]) {
    const planned = setCruisePlan(original, plan, undefined)
    assert.deepEqual(planned.cruisePlan, plan)
    assert.notEqual(planned.cruisePlan, plan, 'A mutable form object must not become the stored object')
    assert.equal(planned.vessel, null)
    assert.deepEqual(planned.stops, [])
    assert.equal(planned.people, original.people)
    assert.equal(planned.contracts, original.contracts)
    assert.deepEqual(validateCovenantState(planned), [])
  }
  assert.equal(Object.hasOwn(original, 'cruisePlan'), false)
})

test('target and flexible-range cruises permit fractional minutes and inclusive duration limits', () => {
  for (const minutes of [1, 1.5, 30 * 24 * 60, COVENANT_LIMITS.durationMinutes]) {
    const target = setCruisePlan(createCovenantState(), { mode: 'target', unit: 'hours', minMinutes: minutes }, undefined)
    assert.deepEqual(validateCovenantState(target), [])
    const range = setCruisePlan(target, { mode: 'range', unit: 'days', minMinutes: minutes, maxMinutes: minutes }, target.cruisePlan)
    assert.deepEqual(validateCovenantState(range), [])
  }
})

test('invalid cruise modes, units, shapes, and contradictory bounds report issues without throwing during validation', () => {
  const invalid = [
    null, [], false, 10, 'days', {},
    { mode: 'deadline', unit: 'hours' },
    { mode: 'open', unit: 'minutes' },
    { mode: 'open', unit: 'hours', minMinutes: 1 },
    { mode: 'open', unit: 'days', maxMinutes: 1 },
    { mode: 'target', unit: 'days' },
    { mode: 'target', unit: 'days', minMinutes: 60, maxMinutes: 120 },
    { mode: 'range', unit: 'days', minMinutes: 60 },
    { mode: 'range', unit: 'hours', minMinutes: 120, maxMinutes: 60 },
    { mode: 'open', unit: 'days', deadline: 1000 },
  ]
  for (const cruisePlan of invalid) {
    assert.ok(validateCovenantState({ ...createCovenantState(), cruisePlan }).length > 0, JSON.stringify(cruisePlan))
    assert.throws(() => setCruisePlan(createCovenantState(), cruisePlan, undefined))
  }
})

test('cruise duration rejects nonfinite, unsafe, zero, negative, or sub-minute bounds', () => {
  for (const value of [NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER, 0, -1, 0.5, COVENANT_LIMITS.durationMinutes + 0.1, '60', null]) {
    for (const cruisePlan of [
      { mode: 'target', unit: 'hours', minMinutes: value },
      { mode: 'range', unit: 'days', minMinutes: value, maxMinutes: COVENANT_LIMITS.durationMinutes },
      { mode: 'range', unit: 'hours', minMinutes: 1, maxMinutes: value },
    ]) {
      assert.ok(validateCovenantState({ ...createCovenantState(), cruisePlan }).length > 0)
      assert.throws(() => setCruisePlan(createCovenantState(), cruisePlan, undefined), /between 1 minute and 365 days/)
    }
  }
})

test('duration changes retain active contracts, reservations, contacts, route identity, and original state', () => {
  const initial = activeVoyage()
  const before = JSON.stringify(initial)
  assert.equal(canEditItinerary(initial), false)
  const planned = setCruisePlan(initial, { mode: 'range', unit: 'days', minMinutes: 1440, maxMinutes: 10 * 1440 }, undefined)
  const changed = setStopDuration(planned, 'A', 3 * 1440, 10)
  assert.equal(changed.contracts, initial.contracts)
  assert.equal(changed.contracts[0].reservedBeds, initial.contracts[0].reservedBeds)
  assert.equal(changed.people, initial.people)
  assert.equal(changed.vessel, initial.vessel)
  assert.equal(changed.stops[1], initial.stops[1])
  assert.deepEqual(changed.stops.map(({ dwellMinutes, ...rest }) => rest), initial.stops.map(({ dwellMinutes, ...rest }) => rest))
  assert.deepEqual(validateCovenantState(changed), [])
  assert.equal(JSON.stringify(initial), before)
})

test('cruise edits reject stale snapshots including absent versus explicitly open and optional bound presence', () => {
  const plan = { mode: 'target', unit: 'days', minMinutes: 1440 }
  const state = setCruisePlan(createCovenantState(), plan, undefined)
  assert.throws(() => setCruisePlan(state, { mode: 'open', unit: 'days' }, undefined), /changed while you were editing/)
  assert.throws(() => setCruisePlan(state, plan, { ...plan, minMinutes: 2880 }), /changed while you were editing/)
  assert.throws(() => setCruisePlan(state, plan, { ...plan, unit: 'hours' }), /changed while you were editing/)
  assert.throws(() => setCruisePlan(state, plan, { ...plan, maxMinutes: undefined }), /changed while you were editing/)
  const open = setCruisePlan(state, { mode: 'open', unit: 'days' }, { minMinutes: 1440, unit: 'days', mode: 'target' })
  assert.throws(() => setCruisePlan(open, plan, undefined), /changed while you were editing/)
  assert.deepEqual(setCruisePlan(open, plan, { ...open.cruisePlan }).cruisePlan, plan)
})

test('stop durations support no linger, fractions, hours, and months through the inclusive yearly cap', () => {
  for (const minutes of [0, 0.25, 60, 36 * 60, 30 * 1440, COVENANT_LIMITS.durationMinutes]) {
    const original = withStops()
    const next = setStopDuration(original, 'A', minutes, 10)
    assert.equal(next.stops[0].dwellMinutes, minutes)
    assert.equal(original.stops[0].dwellMinutes, 10)
    assert.deepEqual(validateCovenantState(next), [])
  }
})

test('stop duration edits reject invalid values, missing stops, and stale baselines', () => {
  for (const minutes of [NaN, Infinity, -Infinity, -0.01, COVENANT_LIMITS.durationMinutes + 1, '30', null]) {
    assert.throws(() => setStopDuration(withStops(), 'A', minutes, 10), /between 0 minutes and 365 days/)
    assert.ok(validateCovenantState({ ...withStops(), stops: [stop('A', minutes)] }).some(issue => /dwell time/.test(issue)))
  }
  assert.throws(() => setStopDuration(withStops(), 'missing', 60, 10), /no longer exists/)
  assert.throws(() => setStopDuration(withStops(), 'A', 60, 20), /changed while you were editing/)
})

test('unchanged timing edits are no-ops and cruise snapshots survive serialization', () => {
  const state = setCruisePlan(withStops(), { mode: 'range', unit: 'days', minMinutes: 2880, maxMinutes: 4320 }, undefined)
  const hydrated = JSON.parse(JSON.stringify(state))
  assert.deepEqual(validateCovenantState(hydrated), [])
  assert.equal(setCruisePlan(state, { ...state.cruisePlan }, { ...hydrated.cruisePlan }), state)
  assert.equal(setStopDuration(state, 'A', 10, 10), state)
})
