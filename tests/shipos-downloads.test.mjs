import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, inflateRawSync } from 'node:zlib'
import test from 'node:test'
import { buildDownloads } from '../scripts/build-downloads.mjs'

function contents(zip) {
  const files = new Map()
  let offset = 0
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(zip.readUInt16LE(offset + 8), 8)
    const size = zip.readUInt32LE(offset + 18)
    const nameLength = zip.readUInt16LE(offset + 26)
    const name = zip.subarray(offset + 30, offset + 30 + nameLength).toString()
    assert.ok(!name.includes('..') && !name.startsWith('/'))
    const start = offset + 30 + nameLength + zip.readUInt16LE(offset + 28)
    const data = inflateRawSync(zip.subarray(start, start + size))
    assert.equal(data.length, zip.readUInt32LE(offset + 22))
    assert.equal(crc32(data), zip.readUInt32LE(offset + 14))
    files.set(name, data.toString())
    offset = start + size
  }
  assert.equal(zip.readUInt32LE(offset), 0x02014b50)
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50)
  assert.equal(zip.readUInt16LE(zip.length - 12), files.size)
  return files
}

test('downloads contain the current full mod, collector dependency, guides and reproducible hashes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shipos-downloads-'))
  try {
    const manifest = await buildDownloads(dir)
    const app = JSON.parse(await readFile(new URL('../package.json', import.meta.url)))
    assert.equal(manifest.version, app.version)
    const ui = await readFile(new URL('../src/ModDownloads.tsx', import.meta.url), 'utf8')
    assert.ok(ui.includes(`modVersion = '${manifest.modVersion}'`))
    assert.ok(ui.includes(`appVersion = '${manifest.version}'`))
    for (const item of manifest.artifacts) {
      const data = await readFile(join(dir, item.file))
      assert.equal(data.length, item.bytes)
      assert.equal(createHash('sha256').update(data).digest('hex'), item.sha256)
      const files = contents(data)
      if (item.file.includes('collector')) {
        assert.ok(files.get('runtime/game-bridge.mjs').includes("from './crew-commands.mjs'"))
        assert.ok(files.get('runtime/crew-commands.mjs').includes('serializeCrewEnvelope'))
        assert.ok(files.get('runtime/npc-deployment.mjs').includes('buildNpcDeploymentPlan'))
        assert.ok(files.get('runtime/navigation.mjs').includes('serializeNavigation'))
        assert.ok(files.has('docs/QUARTERS.md'))
        assert.equal(files.size, 10)
      } else {
        const prefix = 'ShipOSLocalTelemetry/Data/Scripts/ShipOSLocalTelemetry/'
        assert.ok(files.get(prefix + 'ShipOSLocalTelemetrySession.cs').includes(`ModVersion = "${manifest.modVersion}"`))
        assert.ok(files.get(prefix + 'ShipOSCrew.cs').includes('RequestChangeBalance'))
        assert.ok(files.get(prefix + 'ShipOSCommands.cs').includes('/shipos help'))
        assert.ok(files.get('install-shipos-local-telemetry-mod.cmd').includes('ShipOSCrew.cs'))
        assert.ok(files.get('install-shipos-local-telemetry-mod.cmd').includes('ShipOSCommands.cs'))
        assert.ok(files.has('docs/MISSION_CONTROL.md'))
        assert.ok(files.get(prefix + 'ShipOSNavigation.cs').includes('Display only - not autopilot.'))
        assert.ok(files.get('install-shipos-local-telemetry-mod.cmd').includes('ShipOSNavigation.cs'))
        assert.ok(files.get(prefix + 'ShipOSBeds.cs').includes('LargeBlockBed'))
        assert.ok(files.get('install-shipos-local-telemetry-mod.cmd').includes('ShipOSBeds.cs'))
        assert.ok(files.has('docs/QUARTERS.md'))
        assert.ok(files.get(prefix + 'ShipOSDamage.cs').includes('nonFunctionalBlocks'))
        assert.ok(files.get('install-shipos-local-telemetry-mod.cmd').includes('ShipOSDamage.cs'))
        assert.ok(files.get(prefix + 'ShipOSFleetIdentity.cs').includes('radio.HudText'))
        assert.ok(files.get('install-shipos-local-telemetry-mod.cmd').includes('ShipOSFleetIdentity.cs'))
        for (const name of ['ShipOSSurface.cs','ShipOSSurfaceGrid.cs']) {
          assert.ok(files.has(prefix + name))
          assert.ok(files.get('install-shipos-local-telemetry-mod.cmd').includes(name))
        }
        assert.ok(files.has('docs/SURFACE_NAVIGATION.md'))
        assert.equal(files.size, 18)
      }
    }
    assert.equal(manifest.artifacts[0].sha256, manifest.artifacts[2].sha256)
    assert.deepEqual(await buildDownloads(dir), manifest)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
