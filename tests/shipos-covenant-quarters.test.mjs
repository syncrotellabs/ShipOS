import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as quarters from '../src/quarters.ts'
import * as covenant from '../src/covenant.ts'
import * as bridge from '../src/covenantBridge.ts'
import * as catalog from '../src/portraitCatalog.ts'
import * as dispatchModel from '../src/covenantDispatchModel.ts'

const nodeRequire = createRequire(import.meta.url)
async function component(file, mocks = {}) {
  const source = await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', output)(name => mocks[name] || (name.endsWith('.css') ? {} : nodeRequire(name)), module, module.exports)
  return module.exports
}
const noNetwork = { localApi: () => assert.fail('render must not query or mutate the game') }
const quartersModule = await component('Quarters.tsx', { './quarters': quarters, './localState': noNetwork })
const { Quarters, quartersDraftOwner, quartersOwnerChoices, quartersOwnerConflicts, saveCanonicalBedAssignment } = quartersModule
const worldId = 'covenant-quarters-world'
const crewOwner = { kind: 'crew', id: 'crew-ada' }, patientOwner = { kind: 'passenger', id: 'patient-ada' }
const aliases = [[crewOwner, patientOwner]]
const people = [{ ...crewOwner, name: 'Ada', eligible: true }, { ...patientOwner, name: 'Ada', eligible: true }, { kind: 'crew', id: 'candidate', name: 'Candidate', eligible: false }]
const bed = id => ({ id, gridId: 'se-100', gridName: 'Test vessel', name: id, definitionId: 'InsetBed', x: 0, y: 0, z: 0, functional: true, integrity: 1 })
const assignment = (id, owner, extra = {}) => ({ worldId, shipId: 'se-100', bed: bed(id), label: id, ...(owner ? { owner } : {}), ...extra })
const state = assignments => ({ sections: [], assignments })

test('profile-focused bed editing proposes eligible owners only for empty beds', () => {
  assert.deepEqual(quartersDraftOwner(people, undefined, crewOwner), crewOwner)
  assert.equal(quartersDraftOwner(people, undefined, { kind: 'crew', id: 'candidate' }), undefined)
  assert.equal(quartersDraftOwner(people, undefined, { kind: 'crew', id: 'missing' }), undefined)
  const existing = { kind: 'passenger', id: 'someone-else' }
  assert.equal(quartersDraftOwner(people, existing, crewOwner), existing, 'renaming an occupied bed must not replace its owner')
})

test('crew and patient aliases share one owner choice without changing existing assignments', () => {
  const existing = state([assignment('medical-bed', patientOwner, { designation: 'medical' })])
  const before = structuredClone(existing)
  assert.deepEqual(quartersOwnerChoices(people, existing, worldId, aliases).map(person => [person.kind, person.id]), [['passenger', 'patient-ada'], ['crew', 'candidate']])
  assert.deepEqual(quartersOwnerChoices(people, state([]), worldId, aliases).map(person => [person.kind, person.id]), [['crew', 'crew-ada'], ['crew', 'candidate']])
  assert.equal(quartersOwnerConflicts(existing, worldId, crewOwner, undefined, aliases)[0].bed.id, 'medical-bed')
  assert.deepEqual(existing, before)
})

test('linked crew/patient bed moves require fresh confirmation and preserve all other fields and worlds', () => {
  const original = state([assignment('crew-bed', crewOwner, { designation: 'crew', sectionId: 'deck', label: 'Original cabin' }), assignment('other-world-bed', crewOwner, { worldId: 'different-world' })])
  const target = assignment('medical-bed', patientOwner, { designation: 'medical' })
  const before = structuredClone(original)
  assert.throws(() => saveCanonicalBedAssignment(original, target, undefined, aliases), /Review and confirm/)
  assert.throws(() => saveCanonicalBedAssignment(original, target, 'outdated-bed', aliases), /berth changed/)
  const moved = saveCanonicalBedAssignment(original, target, 'crew-bed', aliases)
  assert.deepEqual(original, before)
  assert.equal(moved.assignments.find(item => item.bed.id === 'crew-bed').owner, undefined)
  assert.equal(moved.assignments.find(item => item.bed.id === 'crew-bed').designation, 'crew')
  assert.equal(moved.assignments.find(item => item.bed.id === 'crew-bed').label, 'Original cabin')
  assert.deepEqual(moved.assignments.find(item => item.bed.id === 'other-world-bed').owner, crewOwner)
  assert.deepEqual(moved.assignments.find(item => item.bed.id === 'medical-bed').owner, patientOwner)
  const bad = state([assignment('crew-bed', crewOwner), assignment('patient-bed', patientOwner)])
  assert.throws(() => saveCanonicalBedAssignment(bad, target, 'crew-bed', aliases), /multiple saved berths/)
  assert.equal(bad.assignments.length, 2)
})

test('embedded Quarters prefers a focused person’s existing ship and keeps all section/bulk/owner controls', () => {
  const saved = state([assignment('Elsewhere', { kind: 'crew', id: 'other' }, { shipId: 'se-99' }), assignment('Ada bed', patientOwner)])
  const html = renderToStaticMarkup(React.createElement(Quarters, { worldId, state: saved, setState: () => assert.fail('render writes'), crew: [{ id: 'crew-ada', name: 'Ada', employment: 'hired', clearance: 'Crew' }], passengers: [{ id: 'patient-ada', name: 'Ada', status: 'Prospect' }], readOnly: false, hosted: true, focusOwner: crewOwner, ownerAliases: aliases, preferredShipId: 'se-99', openPerson: () => assert.fail('render navigation') }))
  assert.match(html, /Ada bed bed/)
  assert.doesNotMatch(html, /Elsewhere bed/)
  assert.match(html, /Add section/)
  assert.match(html, /Select Ada bed/)
  assert.match(html, /Edit bed/)
  assert.match(html, /Open passenger record/)
  assert.match(html, /assignments synchronize when private mission sync is enabled/)
  assert.doesNotMatch(html, /Hosted records stay separate/)
})

test('Covenant Quarters & care is the dispatch tab, and the old top-level entry uses the same dispatch renderer', async () => {
  const { CovenantDispatch } = await component('CovenantDispatch.tsx', { './covenant': covenant, './covenantDispatchModel': dispatchModel, './Covie': { Covie: () => null }, './CovenantCruisePlan': { CovenantCruisePlan: () => null }, './CovenantStopDuration': { CovenantStopDuration: () => null } })
  const html = renderToStaticMarkup(React.createElement(CovenantDispatch, { state: covenant.createCovenantState(), setState: () => assert.fail('render writes'), worldId, readOnly: false, contacts: [], position: null, cruiseSpeed: 100, beds: [], tab: 'quarters', people: 'PEOPLE_SENTINEL', quarters: React.createElement('div', null, 'QUARTERS_SENTINEL'), onNavigate: () => {}, onSettle: () => {}, onOpenQuarters: () => {} }))
  assert.match(html, /aria-current="page">Quarters &amp; care/)
  assert.match(html, /QUARTERS_SENTINEL/)
  assert.doesNotMatch(html, /PEOPLE_SENTINEL/)
  const workspace = await readFile(new URL('../src/MissionWorkspace.tsx', import.meta.url), 'utf8')
  assert.match(workspace, /section === 'overview' \|\| section === 'quarters'/)
  assert.match(workspace, /section === 'quarters' \? 'quarters' : covenantTab/)
  assert.doesNotMatch(workspace, /props\.quarters/)
})

async function catalogHarness(changes = {}) {
  const effects = [], writes = []
  const fakeReact = { ...React, useState: value => [typeof value === 'function' ? value() : value, () => {}], useRef: value => ({ current: value }), useEffect: (callback, dependencies) => { effects.push({ callback, dependencies }) } }
  const Dispatch = () => null, People = () => null
  const { CovenantConsole } = await component('CovenantConsole.tsx', { react: fakeReact, './CovenantDispatch': { CovenantDispatch: Dispatch }, './CovenantPeople': { CovenantPeople: People }, './Quarters': quartersModule, './covenant': covenant, './covenantBridge': bridge, './portraitCatalog': catalog, './quarters': quarters, './localState': noNetwork })
  const props = { state: covenant.createCovenantState(), setState: value => writes.push(['state', value]), worldId, readOnly: false, hosted: false, crew: [], setCrew: value => writes.push(['crew', value]), passengers: [], setPassengers: value => writes.push(['passengers', value]), quarters: state([]), setQuarters: () => assert.fail('catalog changes beds'), contacts: [], position: null, cruiseSpeed: 100, portraits: catalog.portraitOptions, portrait: () => null, onNavigate: () => assert.fail('catalog navigates'), onRecordPayout: () => assert.fail('catalog pays'), onOpenRecord: () => {}, log: () => assert.fail('catalog logs game actions'), ...changes }
  const element = CovenantConsole(props)
  const dispatch = element.props.children.find(child => child?.type === Dispatch)
  return { writes, hydrate: effects.find(effect => effect.dependencies?.length === 6).callback, importPortraits: dispatch.props.people.props.onImportPortraitContacts, mutate: dispatch.props.setState, disabled: dispatch.props.readOnly, quarters: dispatch.props.quarters.props.children.find(child => child?.type === Quarters) }
}

test('portrait initialization is a persisted effect, idempotent under repeated effects, and never mutates during render', async () => {
  const harness = await catalogHarness()
  assert.equal(harness.writes.length, 0)
  harness.hydrate()
  assert.equal(harness.writes.filter(([key]) => key === 'state').length, 1)
  assert.equal(harness.writes[0][1].people.length, 84)
  harness.hydrate()
  harness.importPortraits()
  assert.equal(harness.writes.filter(([key]) => key === 'state').length, 1, 'repeated effects/imports do not generate sync or save storms')
})

test('empty hosted worlds wait for synchronization or explicit import, and readonly/unassigned consoles never hydrate', async () => {
  const hosted = await catalogHarness({ hosted: true })
  hosted.hydrate()
  assert.equal(hosted.writes.length, 0, 'an empty newly granted world must remain empty for first local sync')
  hosted.importPortraits()
  assert.equal(hosted.writes[0][1].people.length, 84)
  for (const changes of [{ readOnly: true }, { worldId: 'unassigned-world' }, { worldId: 'hosted-world' }]) {
    const harness = await catalogHarness(changes)
    harness.hydrate()
    assert.throws(() => harness.importPortraits(), /read-only|stable game identity/)
    assert.equal(harness.writes.length, 0)
  }
})

test('auto-assignment callback rejects readonly and mismatched consoles, and does not write without candidates', async () => {
  for (const changes of [{ readOnly: true }, { state: { ...covenant.createCovenantState(), portraitCatalog: { worldId: 'another-mission-world', representedIds: [] } } }]) {
    const harness = await catalogHarness(changes)
    assert.throws(() => harness.quarters.props.onAutoAssign('se-100'), /read-only|another game world/)
    assert.equal(harness.writes.length, 0)
  }
  const normal = await catalogHarness()
  assert.match(normal.quarters.props.onAutoAssign('se-100'), /0 travelers assigned/)
  assert.equal(normal.writes.length, 0)
})

test('bed cards show linked booking portraits and route status without writing permanent owners', () => {
  const saved = state([assignment('Guest bunk', undefined, { designation: 'crew' })])
  const reservation = { worldId, shipId: 'se-100', bedId: 'Guest bunk', contractId: 'trip', personId: 'person-ada', owner: patientOwner, name: 'Ada Traveler', patient: true, status: 'accepted', route: 'Port A → Port B' }
  for (const readOnly of [false, true]) {
    const rendered = []
    const html = renderToStaticMarkup(React.createElement(Quarters, {
      worldId, state: saved, crew: [], passengers: [{ id: patientOwner.id, name: 'Ada Traveler', status: 'Booked' }], readOnly, hosted: true,
      setState: () => assert.fail('render writes'), onAutoAssign: () => assert.fail('render assigns'), openPerson: () => assert.fail('render navigates'),
      reservations: [reservation, { ...reservation, worldId: 'wrong-world', name: 'Wrong World', personId: 'other' }],
      renderOwnerPortrait: owner => { rendered.push(owner); return React.createElement('i', { 'data-traveler-face': owner.id }) },
    }))
    assert.deepEqual(rendered, [patientOwner])
    assert.match(html, /data-traveler-face="patient-ada"/)
    assert.match(html, /Reserved · awaiting pickup · Crew overflow/)
    assert.match(html, /Port A → Port B/)
    assert.match(html, /No permanent owner · booking reserved/)
    assert.match(html, /Auto-assign passengers &amp; patients/)
    assert.doesNotMatch(html, /Wrong World/)
    if (readOnly) assert.match(html, /disabled="">Auto-assign passengers/)
    assert.equal(saved.assignments[0].owner, undefined)
  }
})

test('a catalog receipt bound to another world disables writes and import even before vessel registration', async () => {
  const mismatched = { ...covenant.createCovenantState(), portraitCatalog: { worldId: 'another-mission-world', representedIds: [] } }
  const harness = await catalogHarness({ state: mismatched })
  assert.equal(harness.disabled, true)
  harness.hydrate()
  assert.throws(() => harness.importPortraits(), /another game world/)
  assert.throws(() => harness.mutate(current => ({ ...current, boardCycle: current.boardCycle + 1 })), /another game world/)
  assert.equal(harness.writes.length, 0)
  const normal = await catalogHarness()
  assert.throws(() => normal.mutate(mismatched), /another game world/)
  assert.equal(normal.writes.length, 0)
})

test('Covenant binds to the opened mission world and excludes mismatched telemetry from planning inputs and publication', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  const section = source.slice(source.indexOf('dispatch={(_openCrew, initialTab) => <CovenantConsole'), source.indexOf('opportunities={missionOpportunities}'))
  assert.match(section, /worldId=\{worldId \|\| 'unassigned-world'\}/)
  assert.doesNotMatch(section, /worldId=\{isHostedTelemetry/)
  for (const field of ['contacts', 'position', 'shipName', 'shipId']) assert.match(section, new RegExp(`${field}=\\{covenantTelemetryMatches`))
  assert.match(section, /if \(readOnly \|\| !covenantTelemetryMatches\) return false/)
  assert.match(section, /onOpenRecord=\{\(person, kind\)/)
  assert.match(section, /kind === 'crew'/)
  assert.match(section, /item.id === person.passengerId/)
})

test('bed portraits resolve exact crew/passenger links, prefer current contacts, and accept custom portraits', async () => {
  const { covenantBedPortraitId } = await component('CovenantConsole.tsx', { './CovenantDispatch': { CovenantDispatch: () => null }, './CovenantPeople': { CovenantPeople: () => null }, './Quarters': quartersModule, './covenant': covenant, './covenantBridge': bridge, './portraitCatalog': catalog, './quarters': quarters, './localState': noNetwork })
  const contacts = [
    { id: 'contact-crew', name: 'Alex', crewId: 'shared-id', portraitId: 'portrait-maker-custom' },
    { id: 'contact-passenger', name: 'Alex', passengerId: 'shared-id', portraitId: 'portrait-trauma-doctor' },
    { id: 'contact-cleared', name: 'Alex', crewId: 'cleared-id' },
    { id: 'contact-unknown', name: 'Alex', passengerId: 'unknown-id', portraitId: 'portrait-missing-custom' },
    { id: 'unlinked', name: 'Alex', portraitId: 'portrait-command-red' },
  ]
  const crew = [{ id: 'shared-id', name: 'Alex', portraitId: 'portrait-command-red' }, { id: 'cleared-id', name: 'Alex', portraitId: 'portrait-command-red' }, { id: 'legacy-id', name: 'Alex', portraitId: 'portrait-command-red' }]
  const passengers = [{ id: 'shared-id', name: 'Alex', portraitId: 'portrait-command-red' }, { id: 'unknown-id', name: 'Alex', portraitId: 'portrait-command-red' }, { id: 'legacy-id', name: 'Alex', portraitId: 'portrait-trauma-doctor' }, { id: 'no-photo', name: 'Alex' }]
  const available = [...catalog.portraitOptions, { id: 'portrait-maker-custom', label: 'Captain-authored face' }]
  const before = structuredClone({ contacts, crew, passengers, available })
  const resolve = (kind, id) => covenantBedPortraitId({ kind, id }, contacts, crew, passengers, available)
  assert.equal(resolve('crew', 'shared-id'), 'portrait-maker-custom', 'current contact image wins over old legacy image')
  assert.equal(resolve('passenger', 'shared-id'), 'portrait-trauma-doctor', 'same ID in another owner namespace is a different person')
  assert.equal(resolve('crew', 'cleared-id'), undefined, 'clearing a contact image must not restore its old legacy image')
  assert.equal(resolve('passenger', 'unknown-id'), undefined, 'deleted custom image must not silently become a catalog face')
  assert.equal(resolve('crew', 'legacy-id'), 'portrait-command-red')
  assert.equal(resolve('passenger', 'legacy-id'), 'portrait-trauma-doctor')
  assert.equal(resolve('passenger', 'no-photo'), undefined)
  assert.equal(resolve('crew', 'no-photo'), undefined)
  assert.equal(resolve('crew', 'unlinked'), undefined, 'a contact ID or matching name is not a crew identity link')
  assert.equal(resolve('passenger', 'missing'), undefined)
  assert.deepEqual({ contacts, crew, passengers, available }, before)
})

test('assigned bed cards show owner portraits in editable and read-only views without changing records', () => {
  const assignedCrew = { kind: 'crew', id: 'shared-id' }, assignedPassenger = { kind: 'passenger', id: 'shared-id' }
  const saved = state([
    assignment('Crew berth', assignedCrew),
    assignment('Medical berth', assignedPassenger, { designation: 'medical' }),
    assignment('Archived berth', { kind: 'passenger', id: 'archived' }),
    assignment('Another world berth', assignedCrew, { worldId: 'another-world' }),
  ])
  const crew = [{ id: 'shared-id', name: 'Alex Crew', clearance: 'Crew', employment: 'hired' }]
  const passengers = [{ id: 'shared-id', name: 'Alex Patient', status: 'Prospect' }, { id: 'archived', name: 'Past Passenger', status: 'Delivered' }]
  const before = structuredClone({ saved, crew, passengers })
  for (const readOnly of [false, true]) {
    const rendered = []
    const html = renderToStaticMarkup(React.createElement(Quarters, {
      worldId, state: saved, crew, passengers, readOnly, hosted: true,
      setState: () => assert.fail('portrait display writes assignments'),
      openPerson: () => assert.fail('portrait display opens records'),
      renderOwnerPortrait: owner => { rendered.push(owner); return React.createElement('span', { 'data-owner-portrait': `${owner.kind}:${owner.id}` }, 'CUSTOM_PORTRAIT') },
    }))
    assert.deepEqual(rendered.map(owner => `${owner.kind}:${owner.id}`).sort(), ['crew:shared-id', 'passenger:archived', 'passenger:shared-id'])
    for (const name of ['Alex Crew', 'Alex Patient', 'Past Passenger']) assert.match(html, new RegExp(`role="img" aria-label="Portrait of ${name}"`))
    assert.match(html, /data-owner-portrait="crew:shared-id"/)
    assert.match(html, /data-owner-portrait="passenger:shared-id"/)
    assert.match(html, /no longer eligible for a new berth/)
    assert.doesNotMatch(html, /Another world berth/)
    assert.equal((html.match(/CUSTOM_PORTRAIT/g) || []).length, 3)
    if (readOnly) {
      assert.match(html, /disabled="">Edit bed/)
      assert.match(html, /Read-only access/)
    }
    assert.deepEqual({ saved, crew, passengers }, before)
  }
})

test('missing portraits use neutral initials, while missing profiles and unassigned beds never borrow a face', () => {
  const saved = state([
    assignment('No photo berth', { kind: 'crew', id: 'no-photo' }),
    assignment('Missing owner berth', { kind: 'passenger', id: 'deleted-profile' }),
    assignment('Empty berth'),
  ])
  const crew = [{ id: 'no-photo', name: 'No Photo', clearance: 'Candidate', employment: 'available' }, { id: 'focused-person', name: 'Focused Person', clearance: 'Crew', employment: 'hired' }]
  const before = structuredClone(saved), rendered = []
  const html = renderToStaticMarkup(React.createElement(Quarters, {
    worldId, state: saved, crew, passengers: [], readOnly: true, hosted: true,
    focusOwner: { kind: 'crew', id: 'focused-person' },
    setState: () => assert.fail('fallback display writes assignments'),
    renderOwnerPortrait: owner => { rendered.push(owner); return undefined },
  }))
  assert.deepEqual(rendered, [{ kind: 'crew', id: 'no-photo' }], 'only the actual assigned owner with an existing profile is rendered')
  assert.match(html, /aria-label="No portrait available for No Photo"/)
  assert.match(html, />NP</)
  assert.match(html, /Missing profile \(deleted-profile\)/)
  assert.match(html, /No owner assigned/)
  assert.doesNotMatch(html, /Portrait of Focused Person|No portrait available for Focused Person|portrait-command-red/)
  assert.equal((html.match(/role="img"/g) || []).length, 1)
  assert.deepEqual(saved, before)
  const noRenderer = renderToStaticMarkup(React.createElement(Quarters, { worldId, state: saved, crew, passengers: [], readOnly: true, hosted: true, setState: () => assert.fail('absent renderer writes') }))
  assert.match(noRenderer, /aria-label="No portrait available for No Photo"/)
})

test('Covenant passes only validated owner images to its custom-aware renderer and never persists portrait presentation', async () => {
  const current = covenant.createCovenantState()
  current.people = [
    { id: 'linked-crew', crewId: 'crew-ada', name: 'Ada', portraitId: 'portrait-maker-custom', specialty: 'Engineer' },
    { id: 'linked-passenger', passengerId: 'patient-ada', name: 'Ada', portraitId: 'deleted-custom', specialty: 'Patient' },
  ]
  const crew = [{ id: 'crew-ada', name: 'Ada', employment: 'hired', clearance: 'Crew', portraitId: 'portrait-command-red' }]
  const passengers = [{ id: 'patient-ada', name: 'Ada', status: 'Prospect', portraitId: 'portrait-command-red' }]
  const images = [], before = structuredClone({ current, crew, passengers })
  const harness = await catalogHarness({ state: current, crew, passengers, readOnly: true, portraits: [...catalog.portraitOptions, { id: 'portrait-maker-custom', label: 'Custom Ada' }], portrait: id => { images.push(id); return React.createElement('span', { 'data-custom-portrait': id }) } })
  const renderer = harness.quarters.props.renderOwnerPortrait
  assert.deepEqual(harness.quarters.props.patientIds, ['patient-ada'])
  const image = renderer(crewOwner)
  assert.equal(image.props['data-custom-portrait'], 'portrait-maker-custom')
  assert.ok(renderer(patientOwner) == null)
  assert.ok(renderer({ kind: 'crew', id: 'missing' }) == null)
  assert.deepEqual(images, ['portrait-maker-custom'])
  assert.deepEqual(harness.writes, [])
  assert.deepEqual({ current, crew, passengers }, before)
})
