import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as quarters from '../src/quarters.ts'
import { createCovenantState, generateBoard, acceptContract, bookingIssues, routeLegs } from '../src/covenant.ts'
import { covenantBeds } from '../src/covenantBridge.ts'
import { validateQuartersState } from '../runtime/quarters.mjs'
import { validateState } from '../runtime/server.mjs'

const worldId = 'availability-world', shipId = 'se-100'
const detected = (id = 'bed-1') => ({ id, gridId: shipId, gridName: 'Flagship', name: id, definitionId: 'MyObjectBuilder_CryoChamber/LargeBlockInsetBed', x: 0, y: 0, z: 0, functional: true, integrity: 1 })
const assignment = (extra = {}) => ({ worldId, shipId, bed: detected(), label: 'Guest berth', ...extra })
const scan = (extra = {}) => ({ version: 1, shipId, shipName: 'Flagship', scannedAt: new Date().toISOString(), complete: true, beds: [detected()], ...extra })
const empty = () => ({ sections: [], assignments: [] })
const registered = () => ({ ...createCovenantState(), vessel: { id: shipId, worldId, name: 'Flagship', captain: 'Captain', homePort: '', services: ['passenger'], available: true, cargoCapacityKg: 10000 }, stops: [{ id: 'a', name: 'A', x: 0, y: 0, z: 0, dwellMinutes: 0 }, { id: 'b', name: 'B', x: 1000, y: 0, z: 0, dwellMinutes: 0 }] })

test('passenger availability is explicit, legacy-compatible and never silently clears an owner', () => {
  assert.equal(quarters.passengerBedAvailable(assignment({ designation: 'passenger' })), true)
  assert.equal(quarters.passengerBedAvailable(assignment({ designation: 'passenger', passengerAvailable: false })), false)
  assert.equal(quarters.passengerBedAvailable(assignment({ designation: 'crew', passengerAvailable: true })), false)
  assert.equal(quarters.passengerBedAvailable(assignment({ designation: 'passenger', owner: { kind: 'passenger', id: 'old-person' } })), false)
  const original = assignment({ designation: 'crew', label: 'Spare berth' })
  const enabled = quarters.withPassengerAvailability(original, true)
  assert.equal(enabled.designation, 'passenger')
  assert.equal(enabled.passengerAvailable, true)
  assert.equal(enabled.label, 'Spare berth')
  assert.equal(original.designation, 'crew')
  const disabled = quarters.withPassengerAvailability(enabled, false)
  assert.equal(disabled.designation, 'passenger')
  assert.equal(disabled.passengerAvailable, false)
  const owned = assignment({ owner: { kind: 'crew', id: 'captain' } })
  assert.throws(() => quarters.withPassengerAvailability(owned, true), /owner/)
  assert.deepEqual(quarters.withPassengerAvailability(owned, false).owner, owned.owner)
  assert.notEqual(quarters.bedAssignmentSignature(enabled), quarters.bedAssignmentSignature(disabled))
})

test('passenger availability never silently repurposes Medical beds or changes their owners', () => {
  for (const extra of [{}, { passengerAvailable: false }, { passengerAvailable: true }, { owner: { kind: 'passenger', id: 'patient' } }]) {
    const medical = assignment({ designation: 'medical', label: 'Sickbay 1', ...extra })
    const before = structuredClone(medical)
    assert.throws(() => quarters.withPassengerAvailability(medical, true), /Medical beds|owner/)
    assert.deepEqual(medical, before)
    const closed = quarters.withPassengerAvailability(medical, false)
    assert.equal(closed.designation, 'medical')
    assert.deepEqual(closed.owner, medical.owner)
    assert.equal(quarters.passengerBedAvailable(closed), false)
  }
})

test('the availability flag validates, serializes and survives section moves and owner editing', () => {
  const section = { id: 'deck', worldId, shipId, label: 'Passenger deck' }
  const state = { sections: [section], assignments: [assignment({ designation: 'passenger', passengerAvailable: false })] }
  const moved = quarters.assignBedsToSection(state, [scan()], worldId, shipId, ['bed-1'], 'deck')
  assert.equal(moved.assignments[0].passengerAvailable, false)
  const removed = quarters.removeQuartersSection(moved, worldId, shipId, 'deck')
  assert.equal(removed.assignments[0].passengerAvailable, false)
  assert.doesNotThrow(() => validateState({ 'shipos-quarters': JSON.parse(JSON.stringify(removed)) }))
  for (const invalid of [0, 'true', null]) {
    const bad = { ...state, assignments: [assignment({ passengerAvailable: invalid })] }
    assert.throws(() => validateQuartersState(bad), /availability/)
    assert.throws(() => quarters.saveBedAssignment(empty(), bad.assignments[0]), /availability/)
  }
})

test('closed passenger beds prevent new fares while retaining accepted reservation capacity', () => {
  const state = generateBoard(registered(), 1000)
  const offer = state.contracts.find(item => item.templateId === 'commuter')
  const open = [{ id: 'bed-1', designation: 'passenger', functional: true, confirmed: true, passengerAvailable: true }]
  const closed = open.map(item => ({ ...item, passengerAvailable: false }))
  assert.deepEqual(bookingIssues(state, offer, open), [])
  assert.match(bookingIssues(state, offer, closed).join(' '), /closed to new fares.*Available for passengers/)
  assert.throws(() => acceptContract(state, offer.id, closed), /available now: 0/)
  assert.equal(routeLegs(state, closed)[0].passengerCapacity, 0)
  const booked = acceptContract(state, offer.id, open, 1100)
  assert.equal(routeLegs(booked, closed)[0].passengerCapacity, 1, 'existing booking stays reserved after closing new fares')
  assert.equal(booked.contracts.find(item => item.id === offer.id).reservedBeds[0].bedId, 'bed-1')
  assert.equal(booked.contracts.find(item => item.id === offer.id).status, 'accepted')
})

test('booking messages distinguish missing ship beds, stale scans, damage, owners and reservations', () => {
  const state = generateBoard(registered(), 1000), offer = state.contracts.find(item => item.templateId === 'commuter')
  const usable = { id: 'bed-1', designation: 'passenger', functional: true, confirmed: true }
  assert.match(bookingIssues(state, offer, []).join(' '), /No bed records match registered flagship.*telemetry ship ID/)
  assert.match(bookingIssues(state, offer, [{ ...usable, designation: 'captain' }]).join(' '), /check Available for passengers/)
  assert.deepEqual(bookingIssues(state, offer, [{ ...usable, designation: 'crew' }]), [], 'spare Crew beds now provide overflow')
  assert.match(bookingIssues(state, offer, [{ ...usable, confirmed: false }]).join(' '), /stale or unconfirmed.*take control/)
  assert.match(bookingIssues(state, offer, [{ ...usable, functional: false }]).join(' '), /not functional.*repair/)
  assert.match(bookingIssues(state, offer, [{ ...usable, ownerPersonId: 'other-owner' }]).join(' '), /assigned to someone else/)
  const booked = acceptContract(state, offer.id, [usable], 1100)
  const next = booked.contracts.find(item => item.templateId === 'workers')
  assert.match(bookingIssues(booked, next, [usable]).join(' '), /reserved by overlapping bookings/)
})

test('quarters bridge preserves the toggle without bypassing fresh-scan and world/ship checks', () => {
  const state = registered(), observations = [scan()], quartersState = { sections: [], assignments: [assignment({ designation: 'passenger', passengerAvailable: false })] }
  const beds = covenantBeds(worldId, state, observations, quartersState)
  assert.equal(beds[0].passengerAvailable, false)
  assert.equal(beds[0].confirmed, true)
  assert.equal(covenantBeds(worldId, state, observations, quartersState, Date.now() + 61000)[0].confirmed, false)
  assert.deepEqual(covenantBeds('another-world', state, observations, quartersState), [])
})

test('retired raw ship scans stay hidden only in their world; unmigrated saved records stay visible', () => {
  const retired = { worldId, shipId: 'se-90', replacedByShipId: shipId }
  const oldScan = scan({ shipId: 'se-90', shipName: 'Old Flagship', beds: [detected('old-bed')] })
  const scans = [oldScan, scan()]
  const snapshot = JSON.stringify(scans)
  const state = { ...empty(), retiredShips: [retired] }
  assert.deepEqual(quarters.buildQuartersShips(worldId, scans, state).map(item => item.id), [shipId])
  assert.deepEqual(quarters.buildQuartersRows(worldId, scans, state).map(item => item.bed.id), ['bed-1'])
  assert.equal(quarters.buildQuartersShips('another-world', scans, state).length, 2)
  const unmigrated = { ...state, assignments: [assignment({ shipId: 'se-90', bed: detected('old-bed') })] }
  assert.equal(quarters.buildQuartersRows(worldId, scans, unmigrated).find(item => item.bed.id === 'old-bed').availability, 'unconfirmed')
  assert.equal(JSON.stringify(scans), snapshot, 'raw observations are never rewritten')
  const section = { id: 'deck', worldId, shipId, label: 'Deck' }
  const saved = quarters.saveBedAssignment(quarters.addQuartersSection(state, section), assignment({ sectionId: 'deck' }))
  assert.deepEqual(quarters.removeQuartersSection(saved, worldId, shipId, 'deck').retiredShips, [retired])
  assert.doesNotThrow(() => validateState({ 'shipos-quarters': saved }))
  for (const retiredShips of [[{ ...retired, replacedByShipId: retired.shipId }], [retired, retired], [{ ...retired, worldId: 'short' }], [{ ...retired, shipId: 'bad' }], Array.from({ length: 129 }, (_, index) => ({ ...retired, shipId: `se-${index + 1000}` }))]) {
    assert.throws(() => validateQuartersState({ ...empty(), retiredShips }), /retired quarters/)
  }
})

test('each bed card exposes the availability checkbox with owner protection and read-only support', async () => {
  const source = await readFile(new URL('../src/Quarters.tsx', import.meta.url), 'utf8')
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const nodeRequire = createRequire(import.meta.url), module = { exports: {} }
  new Function('require', 'module', 'exports', output)(name => name === './quarters' ? quarters : name === './localState' ? { localApi: () => assert.fail('render must not fetch') } : name.endsWith('.css') ? {} : nodeRequire(name), module, module.exports)
  const render = (record, readOnly = false) => renderToStaticMarkup(React.createElement(module.exports.Quarters, { worldId, readOnly, hosted: false, state: { sections: [], assignments: [record] }, setState: () => assert.fail('render must not save'), crew: [], passengers: [] }))
  const open = render(assignment({ designation: 'passenger' }))
  assert.match(open, /aria-label="Available for passengers: Guest berth" checked=""/)
  const owned = render(assignment({ designation: 'passenger', owner: { kind: 'crew', id: 'captain' } }))
  assert.match(owned, /aria-label="Available for passengers: Guest berth" disabled=""/)
  assert.match(owned, /Clear the owner in Edit bed/)
  const viewer = render(assignment({ designation: 'passenger' }), true)
  assert.match(viewer, /aria-label="Available for passengers: Guest berth" disabled="" checked=""/)
  for (const readOnly of [false, true]) {
    const medical = render(assignment({ designation: 'medical', passengerAvailable: true }), readOnly)
    assert.doesNotMatch(medical, /aria-label="Available for passengers:/)
    assert.match(medical, /Medical berth · patient work/)
    assert.match(medical, /Medical beds count automatically/)
    assert.match(medical, /not reserved by another booking/)
    assert.match(medical, /Sections group beds/)
  }
})
