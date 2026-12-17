import test from 'node:test'
import assert from 'node:assert/strict'
import { validateCovenantBerthChanges } from '../runtime/quarters.mjs'
import { readFileSync } from 'node:fs'

const contact = { id: 'same-person', crewId: 'crew-one', passengerId: 'patient-one' }
const assignment = (id, kind, worldId = 'same-world') => ({ worldId, bed: { id }, owner: { kind, id: kind === 'crew' ? contact.crewId : contact.passengerId } })
const state = assignments => ({ 'shipos-covenant': { people: [contact] }, 'shipos-quarters': { assignments } })

test('a linked crew/patient identity cannot gain two berths through a state write', () => {
  const before = state([assignment('crew-bunk', 'crew')])
  const after = state([...before['shipos-quarters'].assignments, assignment('medical-bunk', 'passenger')])
  assert.throws(() => validateCovenantBerthChanges(after, before), /only one bed per world/)
  assert.doesNotThrow(() => validateCovenantBerthChanges(state([assignment('medical-bunk', 'passenger')]), before))
  assert.doesNotThrow(() => validateCovenantBerthChanges(state([assignment('crew-bunk', 'crew'), assignment('medical-bunk', 'passenger', 'other-world')]), before))
})

test('unchanged legacy conflicts remain recoverable without silently deleting ownership', () => {
  const old = state([assignment('crew-bunk', 'crew'), assignment('medical-bunk', 'passenger')])
  const unrelatedEdit = structuredClone(old)
  unrelatedEdit['shipos-mission'] = { title: 'Updated voyage' }
  unrelatedEdit['shipos-quarters'].assignments.reverse()
  assert.doesNotThrow(() => validateCovenantBerthChanges(unrelatedEdit, old))
  assert.doesNotThrow(() => validateCovenantBerthChanges(state([assignment('medical-bunk', 'passenger')]), old))
  assert.throws(() => validateCovenantBerthChanges(state([assignment('crew-bunk', 'crew'), assignment('another-bed', 'passenger')]), old), /only one bed/)
  assert.equal(old['shipos-quarters'].assignments.length, 2)
})

test('local and hosted CAS state writes enforce canonical berth integrity', () => {
  for (const file of ['../runtime/server.mjs', '../hosted/server.mjs']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    assert.match(source, /validateCovenantBerthChanges\(body\.state, (?:previous|current)\.state\)/, file)
  }
})
