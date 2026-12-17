import assert from 'node:assert/strict'
import test from 'node:test'
import { nextDispatchStop } from '../src/covenantDispatchModel.ts'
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
