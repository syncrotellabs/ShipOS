import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as covenant from '../src/covenant.ts'
import { portraitOptions } from '../src/portraitCatalog.ts'

const source = await readFile(new URL('../src/CovenantPeople.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
const nodeRequire = createRequire(import.meta.url)
const componentModule = { exports: {} }
new Function('require', 'module', 'exports', compiled)(name => name === './covenant' ? covenant : name.endsWith('.css') ? {} : nodeRequire(name), componentModule, componentModule.exports)
const { CovenantPeople, assertCovenantProfileUnchanged } = componentModule.exports

function person(changes = {}) {
  return { id: 'person-one', name: 'Dr. Ada Vale', source: 'generated', specialty: 'Doctor', qualifications: ['Emergency medicine', 'Zero-G transfer'], biography: 'A reliable medic who likes long voyages.', rate: 1200, employment: 'available', hireTerm: 'voyage', history: [], ...changes }
}
function render(state, readOnly = false, options = {}) {
  return renderToStaticMarkup(createElement(CovenantPeople, {
    state, readOnly, portraits: [], portrait: () => createElement('span', { 'aria-hidden': true }, 'Portrait'),
    setState: () => assert.fail('render must not update records'), onHire: () => assert.fail('render must not hire'), onOpenCrew: () => assert.fail('render must not deploy'),
    ...options,
  }))
}

test('Covenant people presents NPC provenance and performs no record or game actions during render', () => {
  const state = { ...covenant.createCovenantState(), people: [person()] }
  const html = render(state)
  assert.match(html, /Generated NPC profile/)
  assert.match(html, /not a live directory of other players/)
  assert.match(html, /hiring does not move game credits or spawn a character/)
  assert.match(html, /1,200 cr per voyage/)
  assert.match(html, /Emergency medicine/)
  assert.match(html, /Open Dr\. Ada Vale&#x27;s profile/)
  assert.doesNotMatch(html, /Confirm hire|Confirm end of employment/)
})

test('doctor eligibility is visible in cards and profiles without promoting medical support', () => {
  for (const employment of ['available', 'hired']) {
    const doctor = person({ employment })
    const state = { ...covenant.createCovenantState(), people: [doctor] }
    const html = render(state, false, { requestedPerson: { id: doctor.id, sequence: 1 } })
    assert.match(html, /<span>Doctor-qualified<\/span>/)
    assert.match(html, employment === 'hired' ? /meets the staffing requirement/ : /hire this contact to meet the staffing requirement/)
  }
  const support = person({ name: 'Lab technician', specialty: 'Medical / Science', qualifications: ['Clinical sample handling'], employment: 'hired' })
  const before = structuredClone(support)
  const html = render({ ...covenant.createCovenantState(), people: [support] }, false, { requestedPerson: { id: support.id, sequence: 1 } })
  assert.doesNotMatch(html, /Doctor-qualified/)
  assert.match(html, /Medical support roles do not replace a qualified doctor/)
  assert.deepEqual(support, before)
})

test('one stable contact can be crew, passenger and repeat client without duplicate profile cards', () => {
  const state = { ...covenant.createCovenantState(), people: [person({ employment: 'hired', passengerId: 'passenger-legacy' })], contracts: [
    { id: 'contract-one', status: 'completed', clientId: 'person-one', personIds: ['person-one'] },
    { id: 'contract-two', status: 'completed', clientId: 'person-one', personIds: [] },
  ] }
  const html = render(state)
  assert.equal((html.match(/class="shipOsPanel covenantPersonCard"/g) || []).length, 1)
  assert.match(html, /Crew member/)
  assert.match(html, /Repeat traveler \/ client/)
  assert.match(html, /2 completed contracts together/)
  assert.match(html, /Your crew <span>1<\/span>/)
  assert.match(html, /Passengers <span>1<\/span>/)
  assert.match(html, /Clients <span>1<\/span>/)
})

test('read-only registry disables creating contacts but keeps filters and profile reading available', () => {
  const html = render({ ...covenant.createCovenantState(), people: [person()] }, true)
  assert.match(html, /class="covenantPeopleNew" disabled=""/)
  assert.match(html, /<button type="button" aria-pressed="true">All contacts/)
  assert.match(html, /<button type="button" aria-label="Open Dr\. Ada Vale&#x27;s profile">Open profile/)
})

test('profile text is escaped and empty registry explains how to populate it', () => {
  const html = render({ ...covenant.createCovenantState(), people: [person({ source: 'authored', name: '<script>alert(1)</script>', biography: '<img src=x onerror=alert(1)>' })] })
  assert.match(html, /Captain-authored contact/)
  assert.match(html, /&lt;script&gt;/)
  assert.doesNotMatch(html, /<script>|<img src=x/)
  const empty = render(covenant.createCovenantState())
  assert.match(empty, /Your next voyage starts with people/)
  assert.match(empty, /registering your vessel and filing an itinerary/)
})

test('comic profile styling remains scoped to the Covenant registry', async () => {
  const css = await readFile(new URL('../src/covenant-people.css', import.meta.url), 'utf8')
  const selectors = css.split('\n').map(line => line.trim()).filter(line => line && line !== '}' && !line.startsWith('@'))
  assert.ok(selectors.every(line => line.startsWith('#root .shipOsFullPage .covenantPeople')), 'avoid changing telemetry or other ShipOS panels')
  assert.match(css, /#fff8e4/)
  assert.match(css, /focus-visible/)
})

test('profile editor baseline rejects hydrated changes without altering either contact snapshot', () => {
  const original = person()
  const baseline = JSON.stringify(original)
  for (const change of [
    { biography: 'Updated from the other console.' },
    { rate: 7800, hireTerm: 'ongoing' },
    { employment: 'hired', crewId: 'crew-new' },
    { qualifications: ['Navigation'] },
    { history: [{ id: 'trip-one', at: 123, kind: 'booking', note: 'New booking arrived.' }] },
  ]) {
    const latest = person(change)
    const preserved = structuredClone(latest)
    assert.throws(() => assertCovenantProfileUnchanged([latest], original.id, baseline), /profile changed in another view/)
    assert.deepEqual(latest, preserved)
    assert.equal(JSON.stringify(original), baseline)
  }
})

test('profile baseline distinguishes a new contact from a removed or replaced saved identity', () => {
  const saved = person()
  assert.equal(assertCovenantProfileUnchanged([saved], saved.id, JSON.stringify(saved)), saved)
  assert.equal(assertCovenantProfileUnchanged([], 'person-new', null), undefined)
  assert.throws(() => assertCovenantProfileUnchanged([], saved.id, JSON.stringify(saved)), /Cancel and reopen/)
  assert.throws(() => assertCovenantProfileUnchanged([saved], saved.id, null), /identity now exists/)
})

test('employment confirmations reject stale terms and preserve the terms originally reviewed', () => {
  const confirmation = structuredClone(person({ employment: 'hired', rate: 500 }))
  const latest = person({ employment: 'hired', rate: 900 })
  assert.throws(() => assertCovenantProfileUnchanged([latest], confirmation.id, JSON.stringify(confirmation)), /profile changed/)
  assert.equal(confirmation.rate, 500)
  assert.equal(latest.rate, 900)
  assert.equal(latest.employment, 'hired')
})

test('every saved portrait-library contact has its own identity, visible portrait, and editable profile entry', () => {
  const state = covenant.reconcilePortraitContacts(covenant.createCovenantState(), 'world-people-fixture', portraitOptions)
  const renderedPortraits = []
  const html = render(state, false, {
    portraits: portraitOptions,
    portrait: id => { renderedPortraits.push(id); return createElement('i', { 'data-portrait-id': id }) },
    onImportPortraitContacts: () => assert.fail('render must not populate records'),
    onManageBerth: () => assert.fail('render must not navigate or assign a bed'),
  })
  assert.equal(state.people.length, 84)
  assert.equal((html.match(/data-person-id=/g) || []).length, 84)
  assert.equal((html.match(/role="img" aria-label="Portrait of /g) || []).length, 84)
  assert.deepEqual(renderedPortraits, portraitOptions.map(portrait => portrait.id))
  assert.match(html, /Portrait library <span>84<\/span>/)
  assert.match(html, /Portrait-library NPC contact/)
  assert.match(html, /Add portrait contacts/)
  assert.equal((html.match(/>Open profile<\/button>/g) || []).length, 84)
  assert.equal((html.match(/>Quarters \/ bed<\/button>/g) || []).length, 84)
  assert.doesNotMatch(html, /Confirm passenger record|Confirm patient record/)
})

test('patient categories use medical passenger allocations and recorded care, never a doctor occupation alone', () => {
  const people = [person({ id: 'doctor' }), person({ id: 'patient', name: 'Ada Patient', specialty: 'Surveyor', employment: 'unavailable' }), person({ id: 'escort', name: 'Ada Escort', specialty: 'Steward', employment: 'unavailable' }), person({ id: 'legacy', name: 'Legacy Patient', specialty: 'Engineer', employment: 'unavailable', passengerId: 'legacy-file' })]
  const state = { ...covenant.createCovenantState(), people, contracts: [{ id: 'medical-ride', status: 'accepted', clientId: 'patient', personIds: ['patient', 'escort'], medicalBeds: 1 }] }
  const html = render(state, false, { passengers: [{ id: 'legacy-file', name: 'Legacy Patient', status: 'Aboard', medical: 'Captain marked medical transport requested.' }] })
  assert.match(html, /Patients <span>2<\/span>/)
  assert.match(html, /Passengers <span>3<\/span>/)
  assert.match(html, /Other contacts <span>1<\/span>/)
  const doctorCard = html.split('data-person-id="doctor"')[1].split('</article>')[0]
  const escortCard = html.split('data-person-id="escort"')[1].split('</article>')[0]
  assert.doesNotMatch(doctorCard, /<span>Patient<\/span>/)
  assert.doesNotMatch(escortCard, /<span>Patient<\/span>/)
})

test('a requested canonical profile exposes explicit passenger and patient admission without performing either action', () => {
  const state = { ...covenant.createCovenantState(), people: [person({ id: 'first', name: 'Same Name', biography: 'First stable identity' }), person({ id: 'second', name: 'Same Name', biography: 'Second stable identity' })] }
  const options = {
    requestedPerson: { id: 'second', sequence: 1 },
    onManageBerth: () => assert.fail('render must not choose a berth'),
    onAddTraveler: () => assert.fail('render must not admit a passenger or patient'),
  }
  const html = render(state, false, options)
  const profile = html.split('class="shipOsPanel covenantPersonFile"')[1].split('</article>')[0]
  assert.match(profile, /Second stable identity/)
  assert.doesNotMatch(profile, /First stable identity/)
  assert.match(profile, /Manage berth in Quarters/)
  assert.match(profile, />Add as passenger<\/button>/)
  assert.match(profile, />Record as patient<\/button>/)
  assert.doesNotMatch(profile, /Confirm passenger record|Confirm patient record/)
  const readOnly = render(state, true, options)
  assert.match(readOnly, /disabled="">Add as passenger<\/button>/)
  assert.match(readOnly, /disabled="">Record as patient<\/button>/)
  assert.match(readOnly, /<button type="button">Manage berth in Quarters<\/button>/)
})

test('a crew member can review a patient record without being relabeled as a passenger or changing employment', () => {
  const member = person({ employment: 'hired', crewId: 'existing-crew' })
  const html = render({ ...covenant.createCovenantState(), people: [member] }, false, {
    requestedPerson: { id: member.id, sequence: 1 },
    onAddTraveler: () => assert.fail('medical role changes require an explicit confirmation'),
    onImportPortraitContacts: () => assert.fail('no catalog import during render'),
  })
  assert.match(html, /Crew member/)
  assert.match(html, />Record as patient<\/button>/)
  assert.doesNotMatch(html, />Add as passenger<\/button>/)
  assert.match(html, /Detailed crew file/)
  assert.equal(member.employment, 'hired')
})

test('historical relationship badges do not hide admission when no linked passenger file exists', () => {
  const profile = person({ specialty: 'Patient' })
  const state = { ...covenant.createCovenantState(), people: [profile], contracts: [{ id: 'offered-trip', title: 'Proposed ride', createdAt: 1, originName: 'A', destinationName: 'B', status: 'offered', clientId: profile.id, personIds: [profile.id], medicalBeds: 1 }] }
  const html = render(state, false, { requestedPerson: { id: profile.id, sequence: 1 }, onAddTraveler: () => assert.fail('render must not register anyone') })
  assert.match(html, />Add as passenger<\/button>/)
  assert.match(html, />Record as patient<\/button>/)
  assert.doesNotMatch(html, /Confirm passenger record|Confirm patient record/)
})

test('archived passengers have explicit re-admission reviews while dual-role contacts expose both detailed files', () => {
  const profile = person({ passengerId: 'past-passenger', crewId: 'past-crew' })
  const options = { requestedPerson: { id: profile.id, sequence: 1 }, passengers: [{ id: 'past-passenger', name: profile.name, status: 'Delivered', medical: 'Existing care notes' }], onAddTraveler: () => assert.fail('render must not readmit'), onOpenRecord: () => assert.fail('render must not open a record') }
  const state = { ...covenant.createCovenantState(), people: [profile] }
  const html = render(state, false, options)
  assert.match(html, /Review passenger re-admission/)
  assert.match(html, /Review patient re-admission/)
  assert.match(html, /previous passenger record is delivered/)
  assert.match(html, />Detailed crew file<\/button>/)
  assert.match(html, />Passenger &amp; care file<\/button>/)
  assert.doesNotMatch(html, /Confirm patient re-admission|Confirm passenger re-admission/)
  const readonly = render(state, true, options)
  assert.match(readonly, /disabled="">Review patient re-admission/)
  assert.match(readonly, /disabled="">Passenger &amp; care file/)
})
