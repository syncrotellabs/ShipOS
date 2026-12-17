import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MISSION_RECORD_KEYS, missionRecords, applyMissionRecords, mergeMissionRecords } from '../runtime/mission-sync.mjs'

test('mission projection is an explicit schema-backed allowlist, without device secrets or commands', () => {
  const schema = JSON.parse(readFileSync(new URL('../runtime/state-schema.json', import.meta.url)))
  assert.equal(new Set(MISSION_RECORD_KEYS).size, MISSION_RECORD_KEYS.length)
  for (const key of MISSION_RECORD_KEYS) assert.ok(Object.hasOwn(schema, key), key)
  const deviceOrSeparateChannel = [
    'shipos-map-camera-mode', 'shipos-alarm-sound-uplink-enabled', 'shipos-alarm-audio-muted',
    'shipos-current-position', 'shipos-last-telemetry-packet', 'shipos-contact-memory',
    'shipos-contact-memory-visible', 'shipos-telemetry-history', 'shipos-navigation-plan',
    'shipos-planetary-chart-overrides', 'shipos-bridge-config', 'shipos-contact-filters',
    'shipos-contact-search', 'shipos-contact-sort', 'shipos-body-scale-mode',
    'shipos-display-preferences', 'shipos-ai-model', 'shipos-echomail-folder', 'shipos-echomail-search',
  ]
  assert.deepEqual([...MISSION_RECORD_KEYS, ...deviceOrSeparateChannel].sort(), Object.keys(schema).sort(), 'Every persisted field needs an intentional synchronization/privacy decision')
  const privateDeviceKeys = ['shipos-ai-model', 'shipos-bridge-config', 'shipos-last-telemetry-packet', 'shipos-navigation-plan', 'relayToken', '__proto__']
  const source = Object.fromEntries([...privateDeviceKeys, 'shipos-covenant'].map(key => [key, { example: true }]))
  assert.deepEqual(missionRecords(source), { 'shipos-covenant': { example: true } })
  const projected = missionRecords(source)
  projected['shipos-covenant'].example = false
  assert.equal(source['shipos-covenant'].example, true)
})

test('applying a complete projection preserves device settings and propagates shared deletions', () => {
  const source = { 'shipos-ai-model': 'local-model', 'shipos-logs': [1], 'shipos-covenant': { old: true } }
  assert.deepEqual(applyMissionRecords(source, { 'shipos-logs': [], 'shipos-ai-model': 'remote-model' }), {
    'shipos-ai-model': 'local-model', 'shipos-logs': [],
  })
  assert.deepEqual(source['shipos-logs'], [1])
})

test('three-way merge combines independent changes and deletions without mutating inputs', () => {
  const base = { 'shipos-logs': [1], 'shipos-contact-notes': { a: 'old' }, 'shipos-waves': [1] }
  const local = { ...base, 'shipos-logs': [1, 2] }
  const remote = { 'shipos-logs': [1], 'shipos-contact-notes': { a: 'new' } }
  const result = mergeMissionRecords(base, local, remote)
  assert.deepEqual(result, { state: { 'shipos-logs': [1, 2], 'shipos-contact-notes': { a: 'new' } }, conflicts: [] })
  result.state['shipos-logs'].push(3)
  assert.deepEqual(local['shipos-logs'], [1, 2])
})

test('linked vessel, crew, passenger, quarters, and bank edits conflict atomically', () => {
  const base = { 'shipos-covenant': { version: 1 }, 'shipos-bank-entries': [] }
  const local = { ...base, 'shipos-covenant': { version: 2 } }
  const remote = { ...base, 'shipos-bank-entries': [1], 'shipos-logs': ['remote'] }
  const result = mergeMissionRecords(base, local, remote)
  assert.deepEqual(result.state, local)
  assert.deepEqual(result.conflicts, ['shipos-covenant', 'shipos-bank-entries'])
})

test('same concurrent edits are accepted regardless of object key order', () => {
  assert.deepEqual(mergeMissionRecords({}, { 'shipos-contact-notes': { a: 'a', b: 'b' } }, { 'shipos-contact-notes': { b: 'b', a: 'a' } }).conflicts, [])
  assert.deepEqual(mergeMissionRecords({ 'shipos-logs': [1] }, {}, {}), { state: {}, conflicts: [] })
})

test('delete-versus-edit conflict retains the entire local document for explicit resolution', () => {
  const result = mergeMissionRecords({ 'shipos-logs': [1] }, {}, { 'shipos-logs': [1, 2] })
  assert.deepEqual(result, { state: {}, conflicts: ['shipos-logs'] })
})
