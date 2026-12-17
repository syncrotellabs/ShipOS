import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { runGameBridge } from '../runtime/game-bridge.mjs'

test('collector reports connection state without credentials for the installed tray helper', async () => {
  const storageDir = await mkdtemp(join(tmpdir(), 'shipos-collector-status-'))
  const controller = new AbortController()
  const states = []
  let calls = 0
  try {
    await runGameBridge({ url: 'http://192.168.1.20:5174/api/bridge/exchange', token: 'shipos_bridge_' + 'x'.repeat(43), storageDir }, {
      intervalMs: 1, signal: controller.signal, log: () => {}, error: () => {},
      fetch: async () => { if (++calls === 1) return new Response('{}', { status: 200 }); controller.abort(); throw Error('offline') },
      status: value => states.push(value),
    })
    assert.deepEqual(states.map(value => value.connected), [true, false])
    assert.ok(states.every(value => Number.isFinite(Date.parse(value.checkedAt))))
    assert.doesNotMatch(JSON.stringify(states), /shipos_bridge_|192\.168/)
  } finally { await rm(storageDir, { recursive: true, force: true }) }
})

test('installer bundles both modes and protects saved keys without executing pasted commands', async () => {
  const setup = await readFile(new URL('../installer/Setup.cs', import.meta.url), 'utf8')
  const helper = await readFile(new URL('../runtime/helper.ps1', import.meta.url), 'utf8')
  const build = await readFile(new URL('../scripts/build-installer.mjs', import.meta.url), 'utf8')
  assert.match(setup, /Gaming PC: connect to ShipOS/)
  assert.match(setup, /ProtectedData\.Protect[\s\S]*DataProtectionScope\.CurrentUser/)
  assert.match(setup, /Quiet\) RemoteGamePc = File\.Exists\(BridgeFile\)/)
  assert.match(setup, /foreach \(string required/)
  assert.doesNotMatch(setup, /Process\.Start\([^\n]*(?:BridgeToken|connection\.Text)/)
  assert.match(helper, /ProtectedData\]::Unprotect/)
  assert.match(helper, /finally \{ \$env:SHIPOS_BRIDGE_URL = \$previousUrl/)
  assert.match(helper, /game-bridge\.mjs/)
  assert.match(build, /sha256\(node\) !== nodeHash/)
  assert.match(build, /\['build'\]/)
  assert.match(build, /crew-commands\.mjs/)
  assert.match(build, /codeSigned: false/)
})
