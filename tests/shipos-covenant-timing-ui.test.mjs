import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const nodeRequire = createRequire(import.meta.url)
async function loadComponent(name) {
  const source = await readFile(new URL(`../src/${name}.tsx`, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', compiled)(name => name.endsWith('.css') ? {} : nodeRequire(name), module, module.exports)
  return { ...module.exports, source }
}
const cruise = await loadComponent('CovenantCruisePlan')
const stop = await loadComponent('CovenantStopDuration')
const noSave = () => assert.fail('Rendering a duration editor must not update records')
const renderPlan = (plan, readOnly = false) => renderToStaticMarkup(createElement(cruise.CovenantCruisePlan, { plan, readOnly, onSave: noSave }))
const renderStop = (minutes, readOnly = false) => renderToStaticMarkup(createElement(stop.CovenantStopDuration, { stopId: 'port-a', name: 'Port Aurora', minutes, readOnly, onSave: noSave }))

test('cruise planning is available before registering a vessel or adding stops', () => {
  const html = renderPlan(undefined)
  assert.match(html, /How long are we cruising/)
  assert.match(html, /before registering a vessel or choosing a single stop/)
  assert.match(html, /value="open" selected=""/)
  assert.match(html, /Open-ended — we’ll get there when we get there/)
  assert.match(html, /Rough target/)
  assert.match(html, /Flexible range/)
  assert.match(html, /every listed stopover/)
  assert.match(html, /not a deadline, an autopilot command, or a game-clock timer/)
  assert.match(html, /Save cruise plan/)
  assert.doesNotMatch(html, /<form/)
})

test('duration editors preserve fractional and long stays without the former seven-day cap', () => {
  assert.match(renderStop(15), /value="0\.25"/)
  assert.match(renderStop(2160), /value="1\.5"/)
  assert.match(renderStop(525600), /value="365"/)
  assert.match(renderStop(0), /value="0"/)
  assert.match(renderStop(15), /Minutes \(precise\)/)
  assert.match(renderStop(15), /Bookings do not lock your stopover time/)
  assert.match(renderPlan({ mode: 'range', unit: 'days', minMinutes: 2160, maxMinutes: 43200 }), /value="1\.5"/)
  assert.match(renderPlan({ mode: 'range', unit: 'days', minMinutes: 2160, maxMinutes: 43200 }), /value="30"/)
  assert.doesNotMatch(renderStop(2160), /<form/)
})

test('duration editors enforce read-only controls without hiding the plan', () => {
  const html = renderPlan({ mode: 'target', unit: 'days', minMinutes: 2160 }, true)
  assert.match(html, /value="1\.5"/)
  assert.match(html, /<select disabled=""/)
  assert.match(html, /class="covenantPrimary" disabled="">Save cruise plan/)
  assert.match(renderStop(2160, true), /disabled="" value="1\.5"/)
})

test('cruise draft validation rejects invalid ranges and never silently clamps', () => {
  const draft = (minimum, maximum, mode = 'range') => ({ mode, unit: 'days', minimum: { text: '', minutes: minimum }, maximum: { text: '', minutes: maximum } })
  assert.deepEqual(cruise.cruisePlanFromDraft(draft(2160, 43200)), { mode: 'range', unit: 'days', minMinutes: 2160, maxMinutes: 43200 })
  assert.deepEqual(cruise.cruisePlanFromDraft(draft(2160, undefined, 'target')), { mode: 'target', unit: 'days', minMinutes: 2160 })
  assert.deepEqual(cruise.cruisePlanFromDraft(draft(undefined, undefined, 'open')), { mode: 'open', unit: 'days' })
  assert.equal(cruise.cruisePlanFromDraft(draft(1, 525600)).maxMinutes, 525600)
  for (const invalid of [undefined, NaN, Infinity, 0, -1, 0.5, 525600.1]) assert.throws(() => cruise.cruisePlanFromDraft(draft(invalid, 525600)), /between 1 minute and 365 days/)
  for (const invalid of [undefined, NaN, Infinity, 0, -1, 525600.1]) assert.throws(() => cruise.cruisePlanFromDraft(draft(1, invalid)), /upper duration/)
  assert.throws(() => cruise.cruisePlanFromDraft(draft(2160, 1440)), /at least the lower duration/)
  for (const valid of [0, 0.25, 15, 2160, 525600]) assert.equal(stop.validStopMinutes(valid), valid)
  for (const invalid of [undefined, NaN, Infinity, -0.1, 525600.1]) assert.throws(() => stop.validStopMinutes(invalid), /0 to 365 days/)
})

test('editors preserve drafts on hydration conflicts and catch explicit-save failures', () => {
  for (const source of [cruise.source, stop.source]) {
    assert.match(source, /&& dirty/)
    assert.match(source, /if \(readOnly \|\| conflict\) return/)
    assert.match(source, /catch \(error\)/)
    assert.match(source, /changed in another view/)
    assert.match(source, /Reload saved/)
    assert.match(source, /Reset edits/)
    assert.doesNotMatch(source, /Math\.(?:round|floor|ceil|min|max)\([^\n]*factor/)
  }
  assert.match(cruise.source, /onSave\(next, snapshot\(baseline\)\)/)
  assert.match(stop.source, /onSave\(next, baseline\.minutes\)/)
})

test('comic timing styles cannot spill into the telemetry map', async () => {
  const css = await readFile(new URL('../src/covenant-timing.css', import.meta.url), 'utf8')
  const selectors = css.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('/*') && line !== '}' && !line.startsWith('@'))
  assert.ok(selectors.every(line => line.startsWith('#root .shipOsFullPage .covenant ')))
  assert.match(css, /#fff0b4/)
  assert.match(css, /max-width: 760px/)
})
