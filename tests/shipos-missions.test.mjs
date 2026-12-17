import assert from 'node:assert/strict'
import test from 'node:test'
import { buildMissionOpportunities, hireContact, isHiredCrew, missionFromOpportunity } from '../src/missions.ts'
import { cheatCredit, travelDistance, travelEstimate } from '../src/travel.ts'
import { validateState } from '../runtime/server.mjs'

const contact = { id: 'crew-test-01', name: 'Ada', role: 'Engineer', shift: 'Unassigned', status: 'Available', clearance: 'Candidate', employment: 'available', rateMonthly: 500, credentials: ['Welding'], npcRole: 'REPAIR', npcModel: 'Default_Astronaut_Female', suitColor: '#aabbcc' }
test('hiring is explicit, idempotent, preserves NPC parameters, and migrates old crew', () => {
  assert.equal(isHiredCrew(contact), false)
  const hired = hireContact(contact, 123)
  assert.equal(isHiredCrew(hired), true)
  assert.equal(hired.hiredAt, 123)
  assert.equal(hired.npcRole, 'REPAIR')
  assert.equal(hired.suitColor, '#aabbcc')
  assert.equal(hireContact(hired, 456), hired)
  assert.equal(isHiredCrew({ clearance: 'Crew' }), true)
  assert.equal(isHiredCrew({ clearance: 'Candidate' }), false)
  assert.doesNotThrow(() => validateState({ 'shipos-crew-roster': [hired] }))
})

test('opportunities use evidence and recorded needs, suppress stale destinations and duplicate missions', () => {
  const input = { now: 100000, stamp: new Date(99000).toISOString(), position: { x: 0, y: 0, z: 0 }, jobs: [], crew: [contact], alerts: [], supplies: [], contacts: [
    { id: 'gps-test', name: 'Outpost', kind: 'gps', x: 1000, y: 0, z: 0 },
    { id: 'enemy-test', name: 'Enemy', kind: 'station', relationship: 'hostile', x: 100, y: 0, z: 0 },
  ] }
  const items = buildMissionOpportunities(input)
  assert.ok(items.some(item => item.action === 'hire'))
  assert.ok(!items.some(item => item.targetId === 'enemy-test'))
  const survey = items.find(item => item.targetId === 'gps-test')
  assert.match(survey.evidence, /unverified/)
  const mission = missionFromOpportunity(survey, 100000)
  assert.equal(mission.destinationContactId, 'gps-test')
  assert.equal(mission.payout, 0)
  assert.ok(!buildMissionOpportunities({ ...input, jobs: [mission] }).some(item => item.id === survey.id))
  const stale = buildMissionOpportunities({ ...input, now: 200000 })
  assert.ok(stale.some(item => item.id === 'telemetry'))
  assert.ok(!stale.some(item => item.targetId === 'gps-test'))
  assert.doesNotThrow(() => validateState({ 'shipos-job-records': [mission] }))
})

test('corridors measure every 3D leg and ETA uses configured full speed, not current speed', () => {
  const points = [{ id: 'gps-a', name: 'A', x: 0, y: 0, z: 0 }, { id: 'gps-b', name: 'B', x: 300, y: 400, z: 0 }, { id: 'gps-c', name: 'C', x: 300, y: 400, z: 500 }]
  assert.equal(travelDistance(points), 1000)
  assert.equal(travelEstimate(1000, 100), '10s')
  assert.equal(travelEstimate(1000, 200), '5s')
  assert.equal(travelEstimate(1000, 0), 'Set full speed')
  assert.equal(travelEstimate(360000, 100), '1h 0m')
  assert.ok(Number.isNaN(travelDistance([{ x: NaN, y: 0, z: 0 }, points[1]])))
  assert.doesNotThrow(() => validateState({ 'shipos-travel-corridors': [{ id: 'corridor-test', name: 'Test', color: '#aabbcc', visible: true, points }], 'shipos-map-measurement': { fromId: 'gps-a', toId: 'gps-b', fullSpeed: '100', visible: true } }))
})

test('ledger-only cheats are bounded, auditable entries, never an implicit game command', () => {
  const entry = cheatCredit(1_000_000)
  assert.equal(entry.amount, 1_000_000)
  assert.equal(entry.kind, 'income')
  assert.match(entry.notes, /no Space Engineers credits were changed/)
  for (const value of [-1, 0, NaN, Infinity, 1.5, 1_000_000_001]) assert.throws(() => cheatCredit(value))
  assert.doesNotThrow(() => validateState({ 'shipos-bank-entries': [entry] }))
})
