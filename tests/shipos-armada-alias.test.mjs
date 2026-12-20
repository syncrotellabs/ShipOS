import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as armada from '../src/armada.ts'
import { missionRecords } from '../runtime/mission-sync.mjs'
import { publicFleetAliases, publicFlightSnapshot } from '../hosted/public-flight.mjs'
import { createHostedShipOsServer } from '../hosted/server.mjs'

const worldId = 'alias-test-world', grid = { id: 'se-42', name: '[ShipOS] Subgrid', kind: 'ship', relationship: 'owned', x: 1, y: 2, z: 3 }
const record = { ...armada.armadaRecord({ vessels: [] }, worldId, grid), callsign: 'SE 7 Rescue', mission: 'PRIVATE_MISSION', contactIds: ['PRIVATE_PERSON'], captainId: 'PRIVATE_CAPTAIN' }

test('fleet display aliases are world/id scoped and fall back without changing game identity', () => {
  const state = { vessels: [record] }, before = structuredClone(state)
  assert.equal(armada.armadaDisplayName(state, worldId, grid), 'SE 7 Rescue')
  assert.equal(armada.armadaDisplayName(state, 'another-world', grid), grid.name)
  assert.equal(armada.armadaDisplayName(state, worldId, { ...grid, id: 'se-43' }), grid.name)
  assert.equal(armada.normalizeArmadaCallsign('  Rescue  '), 'Rescue')
  assert.equal(armada.normalizeArmadaCallsign('  '), '')
  assert.throws(() => armada.normalizeArmadaCallsign('x'.repeat(81)))
  assert.throws(() => armada.normalizeArmadaCallsign('bad\nname'))
  const renamed = armada.putArmadaRecord(state, { ...record, callsign: armada.normalizeArmadaCallsign('  Tender  ') })
  assert.deepEqual(state, before)
  assert.deepEqual({ ...renamed.vessels[0], callsign: record.callsign }, record)
  assert.equal(missionRecords({ 'shipos-armada': renamed })['shipos-armada'].vessels[0].callsign, 'Tender')
  assert.equal(armada.armadaDisplayName({ vessels: [{ ...record, callsign: '' }] }, worldId, grid), grid.name)
})

test('public projection changes only already-public labels and never adds hidden armada records', () => {
  const stamp = new Date().toISOString(), packet = { x: 0, y: 0, z: 0, stamp, ship: 'Flagship', fleet: [grid] }
  const state = { 'shipos-armada': { vessels: [record, { ...record, id: 'se-99', callsign: 'PRIVATE_HIDDEN_VESSEL' }, { ...record, worldId: 'another-world', callsign: 'PRIVATE_OTHER_WORLD' }] } }
  const aliases = publicFleetAliases(state, worldId)
  const original = publicFlightSnapshot(packet, null, stamp)
  const result = publicFlightSnapshot(packet, null, stamp, Date.now(), aliases)
  assert.equal(result.packet.contacts.length, 1)
  assert.equal(result.packet.contacts[0].name, record.callsign)
  assert.deepEqual({ ...result.packet.contacts[0], name: grid.name }, original.packet.contacts[0])
  assert.equal(result.packet.ship, 'Flagship', 'do not infer the flagship grid identity from a name')
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_|se-42|mission|captain|contactIds/)
  assert.equal(publicFleetAliases(state, 'unrelated-world').size, 0)
  assert.equal(packet.fleet[0].name, '[ShipOS] Subgrid')
})

test('hosted public endpoint reads aliases only from the broadcast world without changing private records', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'shipos-alias-public-'))
  const app = await createHostedShipOsServer({ dataDir, port: 0, publicUrl: 'http://127.0.0.1:0', allowHttp: true, sharedSecret: 'public-alias-test-secret-32-characters', verifySession: () => assert.fail('public reads must not authenticate') })
  const db = new DatabaseSync(path.join(dataDir, 'shipos-hosted.sqlite'))
  t.after(async () => { db.close(); await app.close(); await rm(dataDir, { recursive: true }) })
  const stamp = new Date().toISOString()
  db.prepare('INSERT INTO relayPackets(relayId,worldId,stamp,receivedAt,packet) VALUES (?,?,?,?,?)').run('fixture-relay', worldId, stamp, stamp, JSON.stringify({ worldId, stamp, x: 0, y: 0, z: 0, fleet: [grid] }))
  for (const [id, callsign] of [[worldId, 'Tender'], ['another-world', 'PRIVATE_WRONG_WORLD']]) db.prepare('INSERT INTO worlds VALUES (?,?,?,0,?)').run(id, 'PRIVATE_WORLD', JSON.stringify({ 'shipos-armada': { vessels: [{ ...record, worldId: id, callsign }, { ...record, id: 'se-99', worldId: id, callsign: 'PRIVATE_HIDDEN' }] } }), stamp)
  const before = db.prepare('SELECT * FROM worlds').all()
  const response = await fetch(`http://127.0.0.1:${app.port}/api/public/flight?worldId=another-world`)
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(result.packet.contacts.length, 1)
  assert.equal(result.packet.contacts[0].name, 'Tender')
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_|se-42|mission|captain|contactIds/)
  assert.deepEqual(db.prepare('SELECT * FROM worlds').all(), before)
})

const nodeRequire = createRequire(import.meta.url)
async function component(react = React) {
  const source = await readFile(new URL('../src/ArmadaPanel.tsx', import.meta.url), 'utf8')
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', output)(name => name === './armada' ? armada : name === 'react' ? react : name.endsWith('.css') ? {} : nodeRequire(name), module, module.exports)
  return module.exports.ArmadaPanel
}
const props = readOnly => ({ worldId, observations: [{ grid, observedAt: new Date().toISOString(), sessionId: 'fixture', reporting: true }], now: Date.now(), state: { vessels: [record] }, setState: () => assert.fail('render writes'), people: [], quarters: { sections: [], assignments: [] }, selectedId: grid.id, points: [], readOnly })

test('fleet overview exposes explicit name saving and protects read-only viewers', async () => {
  const ArmadaPanel = await component()
  const editable = renderToStaticMarkup(React.createElement(ArmadaPanel, props(false)))
  assert.match(editable, /aria-label="Rename fleet contact"/)
  assert.match(editable, /Map display name \/ callsign/)
  assert.match(editable, /Save name/)
  assert.match(editable, /Game-reported name: \[ShipOS\] Subgrid/)
  assert.match(editable, /<h3>SE 7 Rescue<\/h3>/)
  const readOnly = renderToStaticMarkup(React.createElement(ArmadaPanel, props(true)))
  assert.match(readOnly, /aria-label="Rename fleet contact"><fieldset disabled=""/)
})

function nodes(element) {
  if (!element || typeof element !== 'object') return []
  return [element, ...React.Children.toArray(element.props?.children).flatMap(nodes)]
}
async function nameEditor(readOnly = false) {
  let cursor = 0, hooks = [], state = { vessels: [structuredClone(record)] }, writes = 0
  const fakeReact = { ...React, useState: initial => {
    const index = cursor++
    if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial
    return [hooks[index], value => { hooks[index] = typeof value === 'function' ? value(hooks[index]) : value }]
  } }
  const ArmadaPanel = await component(fakeReact)
  const input = { ...props(readOnly), state, setState: action => { state = typeof action === 'function' ? action(state) : action; writes++ } }
  const panel = ArmadaPanel(input)
  const detail = nodes(panel).find(item => typeof item.type === 'function')
  hooks = []
  return {
    render: () => { cursor = 0; return detail.type({ ...detail.props, state, record: state.vessels[0] }) },
    externalEdit: () => { state = { vessels: [{ ...state.vessels[0], mission: 'Concurrent mission edit' }] } },
    state: () => state, writes: () => writes,
  }
}
test('Save name is explicit, changes only the alias, and preserves an unsaved mission draft', async () => {
  const editor = await nameEditor()
  let view = editor.render()
  nodes(view).find(item => item.type === 'input' && item.props.placeholder === grid.name).props.onChange({ target: { value: '  Tender  ' } })
  view = editor.render()
  nodes(view).find(item => item.type === 'textarea').props.onChange({ target: { value: 'Unsaved mission draft' } })
  view = editor.render()
  assert.equal(editor.writes(), 0)
  assert.equal(editor.state().vessels[0].callsign, record.callsign)
  nodes(view).find(item => item.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.equal(editor.writes(), 1)
  assert.deepEqual(editor.state().vessels[0], { ...record, callsign: 'Tender' })
  assert.equal(nodes(editor.render()).find(item => item.type === 'textarea').props.value, 'Unsaved mission draft')
})
test('name saving cannot overwrite a concurrent edit or bypass read-only mode', async () => {
  for (const readOnly of [false, true]) {
    const editor = await nameEditor(readOnly)
    let view = editor.render()
    nodes(view).find(item => item.type === 'input' && item.props.placeholder === grid.name).props.onChange({ target: { value: 'New name' } })
    view = editor.render()
    if (!readOnly) editor.externalEdit()
    nodes(view).find(item => item.type === 'form').props.onSubmit({ preventDefault() {} })
    assert.equal(editor.writes(), 0)
    assert.equal(editor.state().vessels[0].callsign, record.callsign)
    if (!readOnly) assert.equal(editor.state().vessels[0].mission, 'Concurrent mission edit')
  }
})

test('map, contact details, selection and route labels read the same saved callsign', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  assert.match(source, /const displayName = armadaDisplayName\(armadaState, worldId \|\| '', grid\)/)
  assert.match(source, /name: `\$\{displayName\}\$\{stale/)
  assert.match(source, /sourceName: grid.name/)
  assert.match(source, /!contact.manualName && isGenericSubgridName\(contact.sourceName\)/, 'a saved alias must not be hidden by its original generic subgrid name')
  assert.match(source, /fleetLabel\(\{ \.\.\.grid, name: armadaDisplayName/)
  assert.match(source, /Plot course for \$\{focusedFleetName/)
})
