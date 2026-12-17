import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as covenant from '../src/covenant.ts'

const source = await readFile(new URL('../src/CovenantPeople.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
const nodeRequire = createRequire(import.meta.url)
const componentModule = { exports: {} }
new Function('require', 'module', 'exports', compiled)(name => name === './covenant' ? covenant : name.endsWith('.css') ? {} : nodeRequire(name), componentModule, componentModule.exports)
const { CovenantPeople, assertCovenantProfileUnchanged } = componentModule.exports

function person(changes = {}) {
  return { id: 'person-one', name: 'Dr. Ada Vale', source: 'generated', specialty: 'Doctor', qualifications: ['Emergency medicine', 'Zero-G transfer'], biography: 'A reliable medic who likes long voyages.', rate: 1200, employment: 'available', hireTerm: 'voyage', history: [], ...changes }
}
function render(state, readOnly = false) {
  return renderToStaticMarkup(createElement(CovenantPeople, {
    state, readOnly, portraits: [], portrait: () => createElement('span', { 'aria-hidden': true }, 'Portrait'),
    setState: () => assert.fail('render must not update records'), onHire: () => assert.fail('render must not hire'), onOpenCrew: () => assert.fail('render must not deploy'),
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
