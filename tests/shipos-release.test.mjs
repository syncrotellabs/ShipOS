import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8')

test('published app, servers and Windows installer report the same release version', async () => {
  const { version } = JSON.parse(await read('package.json'))
  for (const file of ['src/ModDownloads.tsx', 'src/LocalApp.tsx', 'runtime/server.mjs', 'hosted/server.mjs', 'installer/Setup.cs', 'installer/README-FIRST.html', 'README.md']) {
    const source = await read(file)
    const versions = [...source.matchAll(/0\.2\.0-beta\.\d+/g)].map(match => match[0])
    assert.ok(versions.length > 0, file)
    assert.ok(versions.every(value => value === version), 'Version mismatch in ' + file)
  }
  const setup = await read('installer/Setup.cs')
  const assemblyVersion = version.replace('-beta.', '.')
  assert.ok(setup.includes(`AssemblyFileVersion("${assemblyVersion}")`))
  assert.ok(setup.includes(`AssemblyVersion("${assemblyVersion}")`))
})

test('game downloads and current instructions agree with the mod version', async () => {
  const mod = await read('public/shipos/addons/shipos-local-telemetry-mod/ShipOSLocalTelemetry/Data/Scripts/ShipOSLocalTelemetry/ShipOSLocalTelemetrySession.cs')
  const version = /ModVersion = "([\d.]+)"/.exec(mod)?.[1]
  assert.ok(version)
  for (const file of ['src/ModDownloads.tsx', 'src/LocalApp.tsx', 'docs/MISSION_CONTROL.md', 'public/shipos/addons/shipos-local-telemetry-mod/README.md']) assert.ok((await read(file)).includes(version), file)
  assert.ok((await read('installer/Setup.cs')).includes('mod/ShipOSLocalTelemetry/Data/Scripts/ShipOSLocalTelemetry/ShipOSFleetIdentity.cs'))
})

test('split-PC instructions prefer the bundled installer and leave local Ollama private', async () => {
  const app = await read('src/LocalApp.tsx')
  assert.match(app, /paste the entire connection command into the installer/)
  assert.match(app, /No separate Git or Node installation is needed/)
  assert.match(app, /does not need access to Ollama port 11434/)
  assert.match(app, /Advanced: manual Git \/ Node setup/)
})

test('both installer builders include the full runtime import graph and Covenant guide', async () => {
  const required = new Set(['server.mjs', 'game-bridge.mjs'])
  for (const file of required) {
    const source = await read('runtime/' + file)
    for (const match of source.matchAll(/(?:from\s*|import\s*\()\s*['"]\.\/([^'"]+\.mjs)['"]/g)) required.add(match[1])
  }
  for (const file of ['scripts/build-installer.mjs', 'scripts/build-installer.ps1']) {
    const source = await read(file)
    const runtimeList = source.split('\n').find(line => line.includes("'server.mjs'") && line.includes("'game-bridge.mjs'"))
    assert.ok(runtimeList, file)
    for (const dependency of required) assert.ok(runtimeList.includes(`'${dependency}'`), `${file} omits ${dependency}`)
    assert.ok(source.includes('COVENANT.md'), `${file} omits the Covenant guide`)
    assert.ok(source.includes('MISSION_SYNC.md'), `${file} omits the mission synchronization guide`)
  }
})
