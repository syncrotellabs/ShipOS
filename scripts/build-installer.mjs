import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zip } from './build-downloads.mjs'
import { filesUnder, installerSourceHash, root, sha256 } from './installer-artifact.mjs'

// Official Node distribution, checked against nodejs.org's SHASUMS256.txt.
const nodeVersion = '24.19.0'
const nodeHash = '3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237'
const run = (command, args) => execFileSync(command, args, { cwd: root, stdio: 'inherit' })

async function build() {
  const { version } = JSON.parse(await readFile(path.join(root, 'package.json')))
  const output = path.join(root, '.release', version)
  const stage = await mkdtemp(path.join(tmpdir(), 'ShipOS-package-'))
  const cache = path.join(root, '.release/toolchain')
  await mkdir(cache, { recursive: true })
  const nodePath = path.join(cache, `node-${nodeVersion}-win-x64.exe`)
  let node
  try { node = await readFile(nodePath) } catch (error) { if (error.code !== 'ENOENT') throw error }
  if (!node) {
    run('curl', ['--fail', '--location', '--silent', '--show-error', '--max-time', '180', `https://nodejs.org/dist/v${nodeVersion}/win-x64/node.exe`, '-o', nodePath])
    node = await readFile(nodePath)
  }
  if (sha256(node) !== nodeHash) throw Error('Windows Node runtime failed its pinned SHA-256 check.')
  run(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['build'])
  run(process.execPath, ['scripts/collect-licenses.mjs'])
  await cp(path.join(root, 'dist'), path.join(stage, 'dist'), { recursive: true })
  await mkdir(path.join(stage, 'runtime'))
  for (const name of ['server.mjs', 'surface.mjs', 'surface-domain.mjs', 'game-bridge.mjs', 'crew-commands.mjs', 'npc-deployment.mjs', 'navigation.mjs', 'quarters.mjs', 'covenant-domain.mjs', 'armada.mjs', 'comms.mjs', 'mission-sync.mjs', 'mission-relay.mjs', 'command-reference.mjs', 'command-reference.json', 'validate.mjs', 'state-schema.json', 'helper.ps1', 'configure-saves.ps1']) await cp(path.join(root, 'runtime', name), path.join(stage, 'runtime', name))
  await writeFile(path.join(stage, 'runtime/node.exe'), node)
  for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'README.md', 'REQUIREMENTS.md', 'PRIVACY.md', 'SECURITY.md', 'SUPPORT.md']) await cp(path.join(root, name), path.join(stage, name))
  await cp(path.join(root, 'installer/README-FIRST.html'), path.join(stage, 'README-FIRST.html'))
  await cp(path.join(root, 'installer/Launch-ShipOS.cmd'), path.join(stage, 'Launch-ShipOS.cmd'))
  await cp(path.join(root, 'runtime/licenses'), path.join(stage, 'licenses'), { recursive: true })
  await mkdir(path.join(stage, 'docs'))
  for (const name of ['MISSION_CONTROL.md', 'COVENANT.md', 'MISSION_SYNC.md', 'REMOTE_GAME_BRIDGE.md', 'RELEASE_NOTES.md', 'BETA_ACCEPTANCE.md', 'COMMANDS.md', 'NAVIGATION.md', 'SURFACE_NAVIGATION.md', 'QUARTERS.md', 'NPC_DEPLOYMENT.md']) await cp(path.join(root, 'docs', name), path.join(stage, 'docs', name))
  await cp(path.join(root, 'public/shipos/addons/shipos-local-telemetry-mod/ShipOSLocalTelemetry'), path.join(stage, 'mod/ShipOSLocalTelemetry'), { recursive: true })
  const buildDir = await mkdtemp(path.join(tmpdir(), 'ShipOS-compiler-'))
  const compile = (name, payload) => run('dotnet', ['build', 'installer/ShipOS.Setup.csproj', '-c', 'Release', `-p:OutputPath=${buildDir}/`, `-p:AssemblyName=${name}`, `-p:PayloadPath=${payload || ''}`])
  compile('Uninstall')
  await cp(path.join(buildDir, 'Uninstall.exe'), path.join(stage, 'Uninstall.exe'))
  const entries = []
  for (const file of await filesUnder(stage)) entries.push([path.relative(stage, file).split(path.sep).join('/'), await readFile(file)])
  const payload = zip(entries)
  const payloadPath = path.join(buildDir, 'payload.zip')
  await writeFile(payloadPath, payload)
  const name = `ShipOS-${version}-Setup`
  compile(name, payloadPath)
  await mkdir(output, { recursive: true })
  const artifacts = []
  for (const [file, data] of [[`${name}.exe`, await readFile(path.join(buildDir, `${name}.exe`))], ['README-FIRST.html', await readFile(path.join(stage, 'README-FIRST.html'))]]) {
    // Keep old same-version publications recoverable if a build is replaced.
    try { await cp(path.join(output, file), path.join(output, file + `.previous-${Date.now()}`)) } catch (error) { if (error.code !== 'ENOENT') throw error }
    await writeFile(path.join(output, file), data)
    artifacts.push({ file, bytes: data.length, sha256: sha256(data) })
  }
  const manifest = { available: true, schema: 'shipos-windows-installer-v1', version, platform: 'windows-x64', codeSigned: false, nodeVersion, nodeSha256: nodeHash, sourceSha256: await installerSourceHash(), payloadSha256: sha256(payload), artifacts }
  await writeFile(path.join(output, 'RELEASE-MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n')
  await writeFile(path.join(output, 'SHA256SUMS.txt'), artifacts.map(item => `${item.sha256}  ${item.file}`).join('\n') + '\n')
  console.log(`Installer: ${path.join(output, `${name}.exe`)}\nInspection stage: ${stage}\nPayload: ${payloadPath}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await build()
