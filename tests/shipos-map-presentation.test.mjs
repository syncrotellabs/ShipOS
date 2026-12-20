import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { FLEET_MARKER_COLOR, mapContactLabelVisible, mapGpsVisible, normalizeMapPreferences, setGpsVisibility } from '../src/mapPresentation.ts'
import { publicFlightSnapshot } from '../hosted/public-flight.mjs'

test('map labels default to hover; all and legacy filters preserve selected and pinned names', () => {
  assert.deepEqual(normalizeMapPreferences(null), { labelMode: 'hover', hiddenGpsIds: [] })
  for (const mode of ['hover', 'filtered', 'all']) {
    assert.equal(mapContactLabelVisible(mode, true, false, false), true)
    assert.equal(mapContactLabelVisible(mode, false, true, false), true)
  }
  assert.equal(mapContactLabelVisible('hover', false, false, true), false)
  assert.equal(mapContactLabelVisible('filtered', false, false, true), true)
  assert.equal(mapContactLabelVisible('filtered', false, false, false), false)
  assert.equal(mapContactLabelVisible('all', false, false, false), true)
})

test('GPS choices are ID based, immutable and survive reordered/renamed telemetry and future arrivals', () => {
  const original = normalizeMapPreferences(null)
  const hidden = setGpsVisibility(original, ['gps-a', 'gps-b'], false)
  assert.deepEqual(original.hiddenGpsIds, [])
  assert.deepEqual(hidden.hiddenGpsIds, ['gps-a', 'gps-b'])
  assert.equal(mapGpsVisible('gps-a', new Set(hidden.hiddenGpsIds)), false)
  assert.equal(mapGpsVisible('gps-new', new Set(hidden.hiddenGpsIds)), true)
  const visible = setGpsVisibility(hidden, ['gps-a'], true)
  assert.equal(mapGpsVisible('gps-a', new Set(visible.hiddenGpsIds)), true)
  assert.equal(mapGpsVisible('gps-b', new Set(visible.hiddenGpsIds)), false)
  assert.equal(mapGpsVisible('gps-a', new Set(visible.hiddenGpsIds), false), false)
  assert.deepEqual(normalizeMapPreferences(JSON.parse(JSON.stringify(visible))), visible)
})

test('malformed or oversized browser display preferences are safely normalized', () => {
  assert.deepEqual(normalizeMapPreferences({ labelMode: 'bad', hiddenGpsIds: ['a', 'a', 42, null, 'x'.repeat(513)] }), { labelMode: 'hover', hiddenGpsIds: ['a'] })
  assert.equal(normalizeMapPreferences({ hiddenGpsIds: Array.from({ length: 10001 }, (_, i) => String(i)) }).hiddenGpsIds.length, 10000)
  assert.deepEqual(normalizeMapPreferences({ hiddenGpsIds: {} }), normalizeMapPreferences(null))
})

test('public fleet membership uses the enrolled fleet, deduplicates sensor echoes, and exports no private fields', () => {
  const grid = { id: 'se-12', name: 'Fleet drone', kind: 'ship', x: 1, y: 2, z: 3, notes: 'SECRET', crew: ['SECRET'] }
  const snapshot = publicFlightSnapshot({ x: 0, y: 0, z: 0, contacts: [grid, { ...grid, id: 'se-99', name: 'Not enrolled', fleetMember: true }], fleet: [grid] }, null)
  assert.equal(snapshot.packet.contacts.length, 2)
  assert.equal(snapshot.packet.contacts[0].fleetMember, true)
  assert.equal(snapshot.packet.contacts[1].fleetMember, undefined, 'A normal contact cannot claim membership')
  assert.doesNotMatch(JSON.stringify(snapshot), /SECRET|se-12|crew|notes/)
  assert.equal(FLEET_MARKER_COLOR, '#b48aff')
})

test('map wiring filters GPS before clustering/picking, retains detail selection and isolates browser-only preferences', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  const view = source.slice(source.indexOf('function ShipSystemMap'), source.indexOf('function createWedgeGeometry'))
  assert.match(view, /allGps.filter\(contact => mapGpsVisible/)
  assert.match(view, /inputProjectedContact\?\.kind === 'gps' && !mapGpsVisible/)
  assert.match(view, /inputEncounterMemory.filter\(contact => contact.kind !== 'gps'\)/)
  assert.match(view, /fleetContactIds.has\(contact.id\) \? FLEET_MARKER_COLOR/)
  assert.match(view, /contactDefenseEnvelope\(contact\)/, 'Saved envelope overrides remain independent')
  assert.match(view, /onSelectContactRef.current\(contactId\)/)
  assert.match(view, /removeEventListener\('pointermove'/)
  assert.match(view, /role="tooltip"/)
  assert.match(view, /aria-label="GPS visibility"/)
  const hook = await readFile(new URL('../src/useMapPreferences.ts', import.meta.url), 'utf8')
  assert.match(hook, /encodeURIComponent\(scope\)/)
  assert.match(hook, /stored.key === key \? stored.value : initial/)
  assert.doesNotMatch(hook, /fetch\(|localApi|usePersistentState/)
})
