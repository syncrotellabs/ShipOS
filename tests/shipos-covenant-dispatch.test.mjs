import assert from 'node:assert/strict'
import test from 'node:test'
import { nextDispatchStop, voyageTiming, timingDuration, cruisePlanLabel, cruiseBudgetMessage } from '../src/covenantDispatchModel.ts'
import { routeLegs } from '../src/covenant.ts'

const stops = ['A', 'B', 'C'].map((id, index) => ({ id, name: id, x: index * 1000, y: 0, z: 0, dwellMinutes: 0 }))
const booking = (id, originStopId, destinationStopId, status, extra = {}) => ({ id, originStopId, destinationStopId, status, personIds: [], reservedBeds: [], cargoKg: 0, medicalBeds: 0, ...extra })
const state = contracts => ({ version: 1, stops, contracts, people: [], vessel: { cargoCapacityKg: 1000 }, boardCycle: 0 })

test('dispatch projects an earlier pickup before an already-aboard later delivery, independent of insertion order', () => {
  const delivery = booking('first', 'A', 'C', 'aboard')
  const pickup = booking('second', 'B', 'C', 'accepted')
  assert.equal(nextDispatchStop(state([delivery, pickup])).id, 'B')
  assert.equal(nextDispatchStop(state([pickup, delivery])).id, 'B')
})

test('dispatch selects the earliest outstanding delivery or pickup, including departure', () => {
  const later = booking('first', 'A', 'C', 'aboard')
  const earlier = booking('second', 'A', 'B', 'aboard')
  assert.equal(nextDispatchStop(state([later, earlier])).id, 'B')
  assert.equal(nextDispatchStop(state([later, earlier, booking('third', 'A', 'C', 'accepted')])).id, 'A')
})

test('closed and offered work do not override the next active stop; no work uses first destination', () => {
  const contracts = ['offered', 'completed', 'cancelled', 'declined'].map(status => booking(status, 'A', 'B', status))
  assert.equal(nextDispatchStop(state([...contracts, booking('active', 'A', 'C', 'aboard')])).id, 'C')
  assert.equal(nextDispatchStop(state(contracts)).id, 'B')
  assert.equal(nextDispatchStop({ ...state([]), stops: [] }), undefined)
  assert.equal(nextDispatchStop(state([booking('broken', 'missing', 'C', 'accepted')])), undefined)
})

test('displayed leg capacity includes a passenger-owned bed on their booked leg, not other owners', () => {
  const contracts = [booking('guest-booking', 'A', 'B', 'accepted', { personIds: ['guest'], reservedBeds: [{ bedId: 'guest-bed', personId: 'guest' }] })]
  const beds = [
    { id: 'guest-bed', ownerPersonId: 'guest', designation: 'passenger', functional: true, confirmed: true },
    { id: 'other-bed', ownerPersonId: 'other', designation: 'passenger', functional: true, confirmed: true },
  ]
  assert.deepEqual(routeLegs(state(contracts), beds).map(leg => [leg.passengers, leg.passengerCapacity]), [[1, 1], [0, 0]])
})

test('cruise estimates include every stopover, including departure and final port', () => {
  const itinerary = stops.map((stop, index) => ({ ...stop, x: index * 360000, dwellMinutes: [60, 1440, 2880][index] }))
  assert.deepEqual(voyageTiming(itinerary, 100), { distanceMeters: 720000, flightMinutes: 120, stopMinutes: 4380, totalMinutes: 4500 })
  assert.equal(timingDuration(4500), '3d 3h')
  assert.equal(timingDuration(0), '0 min')
  assert.equal(timingDuration(.5), '30 sec')
  assert.equal(timingDuration(Infinity), 'Not estimated')
})

test('missing route or speed stays unknown rather than implying an instant voyage', () => {
  for (const itinerary of [[], stops.slice(0, 1)]) assert.equal(voyageTiming(itinerary, 100).totalMinutes, null)
  for (const speed of [0, -1, NaN, Infinity]) assert.equal(voyageTiming(stops, speed).flightMinutes, null)
  assert.equal(voyageTiming(stops.map(stop => ({ ...stop, x: 0 })), 100).totalMinutes, 0)
})

test('open-ended, target and range budgets remain advisory and work before stops exist', () => {
  const target = { mode: 'target', unit: 'days', minMinutes: 10080 }
  const range = { mode: 'range', unit: 'days', minMinutes: 5760, maxMinutes: 14400 }
  assert.equal(cruisePlanLabel(), 'Open-ended')
  assert.equal(cruisePlanLabel(target), 'About 7 days')
  assert.equal(cruisePlanLabel(range), '4–10 days')
  assert.match(cruiseBudgetMessage(target, null), /saved independently/)
  assert.match(cruiseBudgetMessage(undefined, 900000), /No arrival deadline/)
  assert.match(cruiseBudgetMessage(target, 8640), /1d unallocated/)
  assert.match(cruiseBudgetMessage(range, 8640), /Within your preferred range/)
  assert.match(cruiseBudgetMessage(target, 11520), /1d beyond.*not a deadline/)
  assert.match(cruiseBudgetMessage(range, 15840), /1d beyond.*not a deadline/)
  assert.deepEqual(target, { mode: 'target', unit: 'days', minMinutes: 10080 })
})
