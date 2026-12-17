import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  addQuartersSection, assignBedsToSection, bedAssignmentSignature, bedKey, buildQuartersRows, buildQuartersShips, findOwnerBed,
  quartersPeople, removeQuartersSection, renameQuartersSection, reorderQuartersSection,
  saveBedAssignment,
} from '../src/quarters.ts'

const bed = (id = 'grid-1:0:1:2', name = 'Bed') => ({ id, gridId: 'grid-1', gridName: 'Starling', name, definitionId: 'MyObjectBuilder_Cockpit/LargeBlockBed', x: 0, y: 1, z: 2, functional: true, integrity: 1 })
const scan = (shipId = 'ship-a', beds = [bed()], complete = true, scannedAt = '2026-12-17T12:00:00Z') => ({ version: 1, shipId, shipName: shipId === 'ship-a' ? 'Starling' : 'Kestrel', scannedAt, complete, beds })
const section = (id = 'section-a', shipId = 'ship-a', worldId = 'world-a') => ({ id, worldId, shipId, label: id })
const empty = () => ({ sections: [], assignments: [] })
const assignment = (bedId, extra = {}) => ({ worldId: 'world-a', shipId: 'ship-a', bed: bed(bedId), label: 'Cabin 01', ...extra })

test('bulk section assignment is one immutable update, preserving owners and independent designations', () => {
  const state = { sections: [section()], assignments: [assignment('bed-a', { owner: { kind: 'crew', id: 'ada' }, designation: 'medical' }), assignment('bed-a', { worldId: 'world-b' })] }
  const before = JSON.stringify(state)
  const scans = [scan('ship-a', [bed('bed-a'), bed('bed-b')])]
  const next = assignBedsToSection(state, scans, 'world-a', 'ship-a', ['bed-a', 'bed-b', 'bed-a'], 'section-a')
  assert.equal(next.assignments.length, 3)
  assert.equal(next.assignments[0].owner.id, 'ada')
  assert.equal(next.assignments[0].designation, 'medical')
  assert.equal(next.assignments[0].label, 'Cabin 01')
  assert.equal(next.assignments[1], state.assignments[1], 'other worlds untouched')
  assert.equal(next.assignments[2].label, '')
  assert.equal(next.assignments[2].sectionId, 'section-a')
  assert.equal(JSON.stringify(state), before)
  const cleared = assignBedsToSection(next, scans, 'world-a', 'ship-a', ['bed-a', 'bed-b'])
  assert.equal(cleared.assignments[0].owner.id, 'ada')
  assert.ok(cleared.assignments.every(item => !Object.hasOwn(item, 'sectionId')))
})

test('bulk moves reject stale targets, moved beds and capacity overflow without partially changing records', () => {
  const state = { sections: [section(), section('section-b', 'ship-b')], assignments: [assignment('bed-a')] }
  const before = JSON.stringify(state)
  const scans = [scan('ship-a', [bed('bed-a')]), scan('ship-b', [bed('bed-b')])]
  assert.throws(() => assignBedsToSection(state, scans, 'world-a', 'ship-a', [], 'section-a'), /Select at least/)
  for (const target of ['removed-section', 'section-b']) assert.throws(() => assignBedsToSection(state, scans, 'world-a', 'ship-a', ['bed-a'], target), /this ship/)
  for (const id of ['bed-b', 'disappeared']) assert.throws(() => assignBedsToSection(state, scans, 'world-a', 'ship-a', ['bed-a', id], 'section-a'), /moved or/)
  assert.equal(JSON.stringify(state), before)
  assert.equal(assignBedsToSection(state, [], 'world-a', 'ship-a', ['bed-a'], 'section-a').assignments[0].sectionId, 'section-a', 'saved missing beds can be organized')
  const full = { sections: [], assignments: Array.from({ length: 2048 }, (_, i) => assignment(`bed-${i}`)) }
  assert.throws(() => assignBedsToSection(full, [scan('ship-a', [bed('new')])], 'world-a', 'ship-a', ['bed-0', 'new']), /No beds were moved/)
  assert.equal(full.assignments.length, 2048)
})

test('bulk relocation resolves current ship and discards old section without discarding owner', () => {
  const state = { sections: [section(), section('section-b', 'ship-b')], assignments: [assignment('bed-a', { sectionId: 'section-a', owner: { kind: 'crew', id: 'ada' } })] }
  const scans = [scan('ship-b', [bed('bed-a')])]
  assert.throws(() => assignBedsToSection(state, scans, 'world-a', 'ship-a', ['bed-a'], 'section-a'), /moved/)
  const next = assignBedsToSection(state, scans, 'world-a', 'ship-b', ['bed-a'], 'section-b')
  assert.equal(next.assignments.length, 1)
  assert.equal(next.assignments[0].shipId, 'ship-b')
  assert.equal(next.assignments[0].sectionId, 'section-b')
  assert.equal(next.assignments[0].owner.id, 'ada')
})

test('quarters sections can be added, renamed, reordered, and removed without losing owners', () => {
  let state = addQuartersSection(empty(), section())
  state = addQuartersSection(state, section('section-b'))
  state = addQuartersSection(state, section('other-ship', 'ship-b'))
  state = addQuartersSection(state, section('other-world', 'ship-a', 'world-b'))
  state = renameQuartersSection(state, 'world-a', 'section-a', '  Crew deck  ')
  assert.equal(state.sections[0].label, 'Crew deck')
  state = reorderQuartersSection(state, 'world-a', 'ship-a', 'section-b', -1)
  assert.deepEqual(state.sections.map(item => item.id), ['section-b', 'section-a', 'other-ship', 'other-world'])
  assert.equal(reorderQuartersSection(state, 'world-a', 'ship-a', 'section-b', -1), state)
  state = saveBedAssignment(state, assignment('bed-a', { sectionId: 'section-a', designation: 'captain', owner: { kind: 'crew', id: 'ada' } }))
  const removed = removeQuartersSection(state, 'world-a', 'ship-a', 'section-a')
  assert.equal(removed.assignments[0].sectionId, undefined)
  assert.equal(Object.hasOwn(removed.assignments[0], 'sectionId'), false)
  assert.deepEqual(removed.assignments[0].owner, { kind: 'crew', id: 'ada' })
  assert.equal(removed.assignments[0].label, 'Cabin 01')
  assert.equal(removed.assignments[0].designation, 'captain')
  assert.equal(state.assignments[0].sectionId, 'section-a', 'updates are immutable')
  assert.equal(removed.sections.length, 3)
})

test('bed identity survives label changes and relocation without duplicate owners or rows', () => {
  const state = { sections: [section()], assignments: [assignment('bed-a', { sectionId: 'section-a', owner: { kind: 'crew', id: 'ada' } })] }
  const before = JSON.stringify(state)
  const scans = [scan('ship-a', [bed('bed-a')]), scan('ship-b', [bed('bed-a', 'New physical label')], true, '2026-12-17T12:01:00Z')]
  const rows = buildQuartersRows('world-a', scans, state)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].shipId, 'ship-b')
  assert.equal(rows[0].sectionId, undefined)
  assert.equal(rows[0].label, 'Cabin 01')
  assert.equal(rows[0].bed.name, 'New physical label')
  assert.equal(rows[0].relocated, true)
  assert.equal(rows[0].assignment.owner.id, 'ada')
  assert.equal(JSON.stringify(state), before, 'read-only telemetry never autosaves state')
  const saved = saveBedAssignment(state, { ...state.assignments[0], bed: rows[0].bed, shipId: 'ship-b', sectionId: undefined })
  assert.equal(saved.assignments.length, 1)
  assert.equal(saved.assignments[0].shipId, 'ship-b')
  assert.equal(saved.assignments[0].owner.id, 'ada')
  assert.notEqual(bedKey('world-a', 'bed-a'), bedKey('world-b', 'bed-a'))
})

test('complete, incomplete, and offline scans preserve missing saved beds with accurate uncertainty', () => {
  const state = { sections: [], assignments: [assignment('bed-a', { owner: { kind: 'passenger', id: 'missing-person' } })] }
  assert.equal(buildQuartersRows('world-a', [scan('ship-a', [])], state)[0].availability, 'not-seen')
  assert.equal(buildQuartersRows('world-a', [scan('ship-a', [], false)], state)[0].availability, 'unconfirmed')
  assert.equal(buildQuartersRows('world-a', [], state)[0].availability, 'unconfirmed')
  assert.equal(buildQuartersRows('world-a', [], state)[0].assignment.owner.id, 'missing-person')
  assert.equal(buildQuartersRows('world-b', [], state).length, 0)
  assert.equal(buildQuartersShips('world-a', [], state)[0].id, 'ship-a')
  assert.equal(buildQuartersShips('world-b', [], state).length, 0)
})

test('latest scan for a ship supersedes older complete and duplicate results', () => {
  const state = { sections: [], assignments: [assignment('bed-a')] }
  const scans = [scan('ship-a', [bed('bed-a')]), scan('ship-a', [], false, '2026-12-17T12:01:00Z')]
  assert.equal(buildQuartersRows('world-a', scans, state)[0].availability, 'unconfirmed')
  assert.equal(buildQuartersShips('world-a', scans, state)[0].scan.complete, false)
})

test('one person has one bed per world and moving requires explicit confirmation', () => {
  const owner = { kind: 'crew', id: 'ada' }
  let state = saveBedAssignment(empty(), assignment('bed-a', { owner, designation: 'medical' }))
  assert.equal(findOwnerBed(state, 'world-a', owner).bed.id, 'bed-a')
  assert.throws(() => saveBedAssignment(state, assignment('bed-b', { owner })), /Confirm moving/)
  const moved = saveBedAssignment(state, assignment('bed-b', { owner }), true)
  assert.equal(moved.assignments.find(item => item.bed.id === 'bed-a').owner, undefined)
  assert.equal(moved.assignments.find(item => item.bed.id === 'bed-a').label, 'Cabin 01')
  assert.equal(moved.assignments.find(item => item.bed.id === 'bed-a').designation, 'medical')
  assert.equal(moved.assignments.find(item => item.bed.id === 'bed-b').owner.id, 'ada')
  assert.equal(state.assignments[0].owner.id, 'ada')
  state = saveBedAssignment(state, assignment('bed-b', { worldId: 'world-b', owner }))
  state = saveBedAssignment(state, assignment('bed-c', { owner: { kind: 'passenger', id: 'ada' } }))
  assert.equal(state.assignments.filter(item => item.owner).length, 3, 'world and record kind scope ownership')
})

test('stale bed editor detects ownership and section changes but ignores refreshed observation details', () => {
  const original = assignment('bed-a', { sectionId: 'section-a', owner: { kind: 'crew', id: 'ada' } })
  const signature = bedAssignmentSignature(original)
  assert.notEqual(signature, bedAssignmentSignature({ ...original, owner: undefined }))
  assert.notEqual(signature, bedAssignmentSignature({ ...original, owner: { kind: 'crew', id: 'ben' } }))
  assert.notEqual(signature, bedAssignmentSignature({ ...original, sectionId: undefined }))
  assert.notEqual(signature, bedAssignmentSignature({ ...original, label: 'Cabin 2' }))
  assert.notEqual(signature, bedAssignmentSignature({ ...original, designation: 'captain' }))
  assert.notEqual(signature, bedAssignmentSignature({ ...original, shipId: 'ship-b' }))
  assert.notEqual(signature, bedAssignmentSignature(undefined))
  assert.equal(signature, bedAssignmentSignature({ ...original, bed: { ...original.bed, name: 'Renamed in game', integrity: 0.5 } }))
})

test('bed designations are optional, independent of owner kind, and explicitly clearable', () => {
  for (const designation of ['captain', 'crew', 'passenger', 'medical']) {
    for (const kind of ['crew', 'passenger']) {
      const state = saveBedAssignment(empty(), assignment('bed-a', { designation, owner: { kind, id: 'person-a' } }))
      assert.equal(state.assignments[0].designation, designation)
      assert.equal(state.assignments[0].owner.kind, kind)
      const cleared = saveBedAssignment(state, assignment('bed-a', { owner: state.assignments[0].owner }))
      assert.equal(Object.hasOwn(cleared.assignments[0], 'designation'), false)
    }
  }
  assert.throws(() => saveBedAssignment(empty(), assignment('bed-a', { designation: 'quarantine' })), /Choose Captain/)
  assert.throws(() => saveBedAssignment(empty(), assignment('bed-a', { designation: null })), /Choose Captain/)
  assert.equal(Object.hasOwn(saveBedAssignment(empty(), assignment('bed-a')).assignments[0], 'designation'), false)
})

test('only hired crew and current passengers can receive new assignments; old profiles remain resolvable', () => {
  const people = quartersPeople([
    { id: 'legacy', name: 'Legacy', clearance: 'Crew' },
    { id: 'candidate', name: 'Candidate', clearance: 'Candidate' },
    { id: 'hired', name: 'Hired', employment: 'hired', clearance: 'Crew' },
    { id: 'left', name: 'Former', employment: 'available', clearance: 'Crew' },
  ], [
    { id: 'booked', name: 'Booked', status: 'Booked' },
    { id: 'delivered', name: 'Delivered', status: 'Delivered' },
    { id: 'declined', name: 'Declined', status: 'Declined' },
  ])
  assert.deepEqual(people.filter(item => item.eligible).map(item => item.id), ['legacy', 'hired', 'booked'])
  assert.equal(people.length, 7, 'ineligible historical owners still resolve by ID')
})

test('labels, capacities, and ship-scoped sections have bounded validation', () => {
  assert.throws(() => addQuartersSection(empty(), { ...section(), label: ' ' }))
  assert.throws(() => addQuartersSection(empty(), { ...section(), label: 'a'.repeat(81) }))
  assert.throws(() => addQuartersSection(empty(), { ...section(), label: 'Deck\u0000one' }), /control/)
  assert.throws(() => addQuartersSection({ sections: Array.from({ length: 128 }, (_, i) => section(`section-${i}`)), assignments: [] }, section()), /limit/)
  assert.throws(() => saveBedAssignment(empty(), assignment('bed-a', { label: 'a'.repeat(121) })))
  assert.throws(() => saveBedAssignment(empty(), assignment('bed-a', { label: 'Cabin\n1' })), /control/)
  assert.throws(() => saveBedAssignment({ sections: [section('section-a', 'ship-b')], assignments: [] }, assignment('bed-a', { sectionId: 'section-a' })), /this ship/)
  const full = { sections: [], assignments: Array.from({ length: 2048 }, (_, i) => assignment(`bed-${i}`)) }
  assert.throws(() => saveBedAssignment(full, assignment('overflow')), /limit/)
  assert.equal(saveBedAssignment(full, assignment('bed-0', { label: '' })).assignments.length, 2048)
  assert.equal(buildQuartersRows('world-a', [scan()], empty())[0].label, 'Bed', 'empty label follows detected name')
})

test('quarters UI keeps browsing enabled for viewers and never writes telemetry on refresh', () => {
  const source = readFileSync(new URL('../src/Quarters.tsx', import.meta.url), 'utf8')
  assert.match(source, /\/api\/quarters\/beds\?worldId=/)
  assert.doesNotMatch(source, /<fieldset[^>]*disabled/)
  assert.match(source, /Assignments are ShipOS records, not physical occupancy or NPC orders/)
  assert.match(source, /No ship beds scanned yet/)
  assert.doesNotMatch(source, /window\.confirm/)
  assert.match(source, /Confirm remove section/)
  assert.match(source, /Confirm move/)
  assert.match(source, /confirmedFrom !== previous\[0\]\?\.bed.id/)
  assert.match(source, /bedAssignmentSignature\(existing\) !== expectedSignature/)
  assert.match(source, /The old bed will have no owner/)
  assert.match(source, /setCatalog\(value\)/)
  assert.match(source, /key=\{bedKey\(props.worldId, row.bed.id\)\}/)
  assert.match(source, /editBaseline !== bedAssignmentSignature\(row.assignment\)/)
  assert.match(source, /<button type="button" onClick=\{\(\) => props.openPerson\?\.\(person.kind, person.id\)\}/, 'profile navigation stays available while its editor enforces read-only access')
  assert.match(source, /const readOnly = props.readOnly \|\| worldMismatch/)
  assert.match(source, /status === 409\) \{ setCatalog\(null\); setWorldMismatch\(true\)/)
  assert.match(source, /if \(busy \|\| !props.worldId\) return/)
  assert.match(source, /Bed designation<select/)
  assert.match(source, /Medical is a planning label, not a detected treatment capability/)
})
