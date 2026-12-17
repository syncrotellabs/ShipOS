import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { blockDamageReport } from '../src/damage.ts'
import { focusedTelemetry, playerTrailPacket } from '../src/fleet.ts'
import { validatePacket, createShipOsServer } from '../runtime/server.mjs'

const block = (id = '1', name = 'Port reactor') => ({ id: `se-block-${id}`, name })
const packet = (extra = {}) => ({ source: 'local-mod', worldId: 'damage-test-world', stamp: new Date().toISOString(), x: 1, y: 2, z: 3, contacts: [], nonFunctionalBlockCount: 1, nonFunctionalBlocks: [block()], ...extra })

test('damage summary displays actual names and handles old, partial, repaired and malformed reports', () => {
  assert.equal(blockDamageReport(null).detail, '')
  assert.equal(blockDamageReport(packet()).detail, '1 non-functional block: Port reactor')
  const names = [block('1', 'Port reactor'), block('2', 'Port reactor'), block('3', 'Door'), block('4', 'Battery')]
  const multiple = blockDamageReport(packet({ nonFunctionalBlockCount: 6, nonFunctionalBlocks: names }))
  assert.equal(multiple.detail, '6 non-functional blocks: Port reactor, Port reactor, Door (+3 more)')
  assert.equal(multiple.blocks.length, 4, 'distinct blocks with duplicate names remain visible')
  assert.equal(multiple.missing, 2)
  assert.match(blockDamageReport(packet({ nonFunctionalBlocks: undefined })).detail, /names not reported; update the Windows mod/)
  assert.deepEqual(blockDamageReport(packet({ nonFunctionalBlockCount: 0 })).blocks, [], 'old names cannot survive a repaired count')
  assert.equal(blockDamageReport(packet({ nonFunctionalBlockCount: undefined })).detail, '')
  assert.deepEqual(blockDamageReport(packet({ nonFunctionalBlocks: [block(), block(), null, block('2', ''), block('3', 'bad\nname')] })).blocks, [block()])
  const capped = blockDamageReport(packet({ nonFunctionalBlockCount: 70, nonFunctionalBlocks: Array.from({ length: 70 }, (_, i) => block(String(i))) }))
  assert.equal(capped.blocks.length, 64); assert.equal(capped.missing, 6)
})

test('damage packets validate bounded names, counts and IDs for player and tagged grid readings', () => {
  assert.equal(validatePacket(packet()).nonFunctionalBlocks[0].name, 'Port reactor')
  const legacy = packet(); delete legacy.nonFunctionalBlocks
  assert.equal(validatePacket(legacy).nonFunctionalBlockCount, 1, 'old mods remain compatible')
  assert.equal(validatePacket(packet({ nonFunctionalBlockCount: 0, nonFunctionalBlocks: [] })).nonFunctionalBlocks.length, 0)
  const invalid = [null, {}, [block(), block()], [block('1', '')], [block('1', 'x'.repeat(161))], [block('1', 'bad\u0000')], [{ id: 12, name: 'Door' }], [{ ...block(), command: 'no' }], [block('1.5')], Array.from({ length: 65 }, (_, i) => block(String(i))) ]
  for (const nonFunctionalBlocks of invalid) assert.throws(() => validatePacket(packet({ nonFunctionalBlocks, nonFunctionalBlockCount: 70 })))
  for (const count of [-1, 0, 0.5, undefined, '1']) assert.throws(() => validatePacket(packet({ nonFunctionalBlockCount: count })))
  const fleet = [{ id: 'se-123', name: '[ShipOS] Drone', tag: '[ShipOS]', relationship: 'owned', kind: 'ship', x: 0, y: 0, z: 0, nonFunctionalBlockCount: 1, nonFunctionalBlocks: [block('9', 'Drone gyro')] }]
  const input = packet({ fleetTag: '[ShipOS]', fleet })
  assert.equal(validatePacket(input).fleet[0].nonFunctionalBlocks[0].name, 'Drone gyro')
  assert.equal(focusedTelemetry(input, fleet[0]).nonFunctionalBlocks[0].name, 'Drone gyro', 'focused grid never inherits player damage names')
  assert.equal(playerTrailPacket(input).nonFunctionalBlocks, undefined, 'do not duplicate names into every trail sample')
  fleet[0].nonFunctionalBlocks = [block('9', 'bad\nlabel')]
  assert.throws(() => validatePacket(input))
})

test('local API preserves names and replaces them on repair without writing mission records', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'shipos-damage-test-'))
  const app = await createShipOsServer({ port: 0, watchFile: '', dataDir })
  t.after(async () => { await app.close(); await rm(dataDir, { recursive: true }) })
  const session = await fetch(app.url + '/api/session'), headers = { Cookie: session.headers.get('set-cookie').split(';')[0] }
  const get = route => fetch(app.url + route, { headers }).then(response => response.json())
  app.ingest(packet())
  const state = await get('/api/state')
  assert.deepEqual((await get('/api/telemetry/latest')).nonFunctionalBlocks, [block()])
  app.ingest(packet({ stamp: new Date(Date.now() + 1000).toISOString(), nonFunctionalBlockCount: 0, nonFunctionalBlocks: [] }))
  assert.deepEqual((await get('/api/telemetry/latest')).nonFunctionalBlocks, [])
  assert.deepEqual((await get('/api/state')).state, state.state)
  assert.equal((await get('/api/state')).revision, state.revision)
})

test('alarm UI refreshes current reason, shows a named block list and keeps acknowledgement controls', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  assert.match(source, /detail: blockDamageReport\(packet\).detail/)
  assert.match(source, /masterAlarm.level === 'critical' && masterAlarmCriticalReason \? masterAlarmCriticalReason : masterAlarm.reason/)
  assert.match(source, /aria-label="Non-functional block details"/)
  assert.match(source, /blockDamage.blocks.map\(block => <li key=\{block.id\}>\{block.name\}/)
  assert.match(source, /Last known reading \(telemetry stale\)/)
  assert.match(source, /onClick=\{resetMasterAlarm\}/)
  const mod = await readFile(new URL('../public/shipos/addons/shipos-local-telemetry-mod/ShipOSLocalTelemetry/Data/Scripts/ShipOSLocalTelemetry/ShipOSLocalTelemetrySession.cs', import.meta.url), 'utf8')
  assert.match(mod, /AppendBlockDamage\(packet, terminals\)/)
})
