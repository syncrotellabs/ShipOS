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
  return { writes, hydrate: effects.find(effect => effect.dependencies?.length === 6).callback, importPortraits: dispatch.props.people.props.onImportPortraitContacts, mutate: dispatch.props.setState, disabled: dispatch.props.readOnly }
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
