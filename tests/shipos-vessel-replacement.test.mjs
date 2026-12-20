import assert from 'node:assert/strict'
import test from 'node:test'
import { planVesselReplacement } from '../runtime/vessel-replacement.mjs'

const worldId = 'replacement-world'
const sourceShipId = 'se-100', targetShipId = 'se-200'
const bed = (id, shipId, number, x) => ({ id, gridId: shipId, gridName: shipId, name: `Inset Bed ${number}${shipId === sourceShipId ? ', Passenger cabin' : ''}`, definitionId: 'MyObjectBuilder_CryoChamber/LargeBlockInsetBed', x, y: 0, z: 0, functional: true, integrity: 1 })
function fixture() {
  const source = [bed('old-1', sourceShipId, 1, 0), bed('old-2', sourceShipId, 2, 3)]
  const target = [bed('new-1', targetShipId, 1, 100), bed('new-2', targetShipId, 2, 103)]
  return { worldId, sourceShipId, targetShipId, scans: [{ version: 1, shipId: sourceShipId, shipName: 'Stellan', complete: true, beds: source }, { version: 1, shipId: targetShipId, shipName: 'Stellan [ShipOS]', complete: true, beds: target }], state: {
    'shipos-quarters': { sections: [{ id: 'section-1', shipId: sourceShipId, worldId, label: 'Deck 2' }], assignments: source.map((bed, index) => ({ worldId, shipId: sourceShipId, bed, label: index ? '' : 'Private cabin', sectionId: 'section-1', designation: 'passenger', passengerAvailable: true, ...(index ? {} : { owner: { kind: 'passenger', id: 'guest' } }) })) },
    'shipos-covenant': { vessel: { id: sourceShipId, worldId, name: 'Stellan', captain: 'Captain' }, people: [], stops: [{ id: 'stop' }], contracts: [{ status: 'accepted', reservedBeds: [{ bedId: 'old-1', personId: 'guest' }] }, { status: 'completed', reservedBeds: [{ bedId: 'old-2', personId: 'old-guest' }], history: 'Keep history' }] },
    'shipos-passenger-files': [{ id: 'guest', cabin: 'old-1', status: 'Booked' }],
    'shipos-logs': [{ entry: 'Historic Stellan record', shipId: sourceShipId }],
  } }
}
test('replacement preserves sections, settings, owners and history while remapping active berth references', () => {
  const input = fixture(), before = structuredClone(input)
  const result = planVesselReplacement(input), q = result.state['shipos-quarters'], c = result.state['shipos-covenant']
  assert.deepEqual(input, before, 'planner never mutates input or observations')
  assert.equal(q.sections[0].shipId, targetShipId)
  assert.deepEqual(q.assignments.map(a => [a.shipId, a.bed.id, a.label, a.passengerAvailable]), [[targetShipId, 'new-1', 'Private cabin', true], [targetShipId, 'new-2', 'Inset Bed 2, Passenger cabin', true]])
  assert.deepEqual(q.assignments[0].owner, { kind: 'passenger', id: 'guest' })
  assert.deepEqual(q.retiredShips, [{ worldId, shipId: sourceShipId, replacedByShipId: targetShipId }])
  assert.equal(c.vessel.id, targetShipId); assert.equal(c.vessel.name, 'Stellan [ShipOS]')
  assert.equal(c.contracts[0].reservedBeds[0].bedId, 'new-1')
  assert.deepEqual(c.contracts[1], before.state['shipos-covenant'].contracts[1])
  assert.deepEqual(c.stops, before.state['shipos-covenant'].stops)
  assert.deepEqual(result.state['shipos-logs'], before.state['shipos-logs'])
  assert.equal(result.state['shipos-passenger-files'][0].cabin, 'new-1')
  assert.equal(result.receipt.beds.length, 2)
})
test('replacement refuses missing/ambiguous/mismatched bed layouts', () => {
  for (const mutate of [input => input.scans[1].beds.pop(), input => { input.scans[1].beds[1].name = 'Inset Bed 1' }, input => { input.scans[1].beds[1].x += 2 }, input => { input.scans[1].complete = false }, input => { input.scans[1].shipName = 'Untagged vessel' }]) {
    const input = fixture(); mutate(input); assert.throws(() => planVesselReplacement(input))
  }
})
test('replacement rejects target assignment conflicts and preserves other worlds', () => {
  const input = fixture()
  const occupied = { ...input.state['shipos-quarters'].assignments[0], bed: input.scans[1].beds[0], shipId: targetShipId }
  input.state['shipos-quarters'].assignments.push(occupied)
  assert.throws(() => planVesselReplacement(input), /already has saved settings/)
  occupied.worldId = 'another-world'
  delete occupied.sectionId
  assert.deepEqual(planVesselReplacement(input).state['shipos-quarters'].assignments.at(-1), occupied)
})
test('replacement rejects retired identities and two independently edited armada entries', () => {
  const input = fixture()
  input.state['shipos-quarters'].retiredShips = [{ worldId, shipId: sourceShipId, replacedByShipId: 'se-300' }]
  assert.throws(() => planVesselReplacement(input), /already retired/)
  delete input.state['shipos-quarters'].retiredShips
  input.state['shipos-armada'] = { vessels: [{ worldId, id: sourceShipId }, { worldId, id: targetShipId }] }
  assert.throws(() => planVesselReplacement(input), /Both armada records/)
})

test('replacement refuses to orphan an active reservation for a removed bed', () => {
  const input = fixture()
  input.state['shipos-covenant'].contracts[0].reservedBeds[0].bedId = 'removed-old-bed'
  assert.throws(() => planVesselReplacement(input), /active booking references an unmapped bed/)
})
