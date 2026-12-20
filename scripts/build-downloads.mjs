import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'
import { commandHelpFile, renderCommandHelp } from './generate-command-help.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const modRoot = 'public/shipos/addons/shipos-local-telemetry-mod'
const scripts = 'ShipOSLocalTelemetry/Data/Scripts/ShipOSLocalTelemetry'

// Small, deterministic ZIPs using Node's built-ins: identical on Linux and Windows.
export function zip(files) {
  const local = [], central = []
  let offset = 0
  for (const [filename, contents] of files) {
    const name = Buffer.from(filename)
    const data = Buffer.from(contents)
    const compressed = deflateRawSync(data)
    const crc = crc32(data)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x800, 6) // UTF-8 names
    header.writeUInt16LE(8, 8)
    header.writeUInt16LE(33, 12) // 1980-01-01, reproducible timestamp
    header.writeUInt32LE(crc, 14)
    header.writeUInt32LE(compressed.length, 18)
    header.writeUInt32LE(data.length, 22)
    header.writeUInt16LE(name.length, 26)
    local.push(header, name, compressed)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    header.copy(entry, 6, 4, 30)
    entry.writeUInt32LE(offset, 42)
    central.push(entry, name)
    offset += header.length + name.length + compressed.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, directory, end])
}

export async function buildDownloads(outputDir = path.join(root, 'public/shipos/addons')) {
  if (await readFile(commandHelpFile, 'utf8') !== renderCommandHelp()) throw Error('Command help is stale. Run pnpm commands before packaging.')
  const read = name => readFile(path.join(root, name))
  const { version } = JSON.parse(await read('package.json'))
  const session = await read(`${modRoot}/${scripts}/ShipOSLocalTelemetrySession.cs`)
  const modVersion = /private const string ModVersion = "([\d.]+)"/.exec(session.toString())?.[1]
  if (!modVersion) throw Error('Cannot determine the telemetry mod version.')
  const mod = zip([
    [`${scripts}/ShipOSLocalTelemetrySession.cs`, session],
    [`${scripts}/ShipOSCrew.cs`, await read(`${modRoot}/${scripts}/ShipOSCrew.cs`)],
    [`${scripts}/ShipOSCommands.cs`, await readFile(commandHelpFile)],
    [`${scripts}/ShipOSNavigation.cs`, await read(`${modRoot}/${scripts}/ShipOSNavigation.cs`)],
    [`${scripts}/ShipOSBeds.cs`, await read(`${modRoot}/${scripts}/ShipOSBeds.cs`)],
    [`${scripts}/ShipOSDamage.cs`, await read(`${modRoot}/${scripts}/ShipOSDamage.cs`)],
    [`${scripts}/ShipOSFleetIdentity.cs`, await read(`${modRoot}/${scripts}/ShipOSFleetIdentity.cs`)],
    [`${scripts}/ShipOSSurface.cs`, await read(`${modRoot}/${scripts}/ShipOSSurface.cs`)],
    [`${scripts}/ShipOSSurfaceGrid.cs`, await read(`${modRoot}/${scripts}/ShipOSSurfaceGrid.cs`)],
    ['install-shipos-local-telemetry-mod.cmd', await read(`${modRoot}/install-shipos-local-telemetry-mod.cmd`)],
    ['README.md', (await read(`${modRoot}/README.md`)).toString().replace('../../../../docs/MISSION_CONTROL.md', 'docs/MISSION_CONTROL.md')],
    ['docs/MISSION_CONTROL.md', await read('docs/MISSION_CONTROL.md')],
    ['docs/REMOTE_GAME_BRIDGE.md', await read('docs/REMOTE_GAME_BRIDGE.md')],
    ['docs/NAVIGATION.md', await read('docs/NAVIGATION.md')],
    ['docs/SURFACE_NAVIGATION.md', await read('docs/SURFACE_NAVIGATION.md')],
    ['docs/QUARTERS.md', await read('docs/QUARTERS.md')],
    ['docs/NPC_DEPLOYMENT.md', await read('docs/NPC_DEPLOYMENT.md')],
    ['LICENSE', await read('LICENSE')],
  ])
  const collector = zip([
    ['runtime/game-bridge.mjs', await read('runtime/game-bridge.mjs')],
    ['runtime/crew-commands.mjs', await read('runtime/crew-commands.mjs')],
    ['runtime/npc-deployment.mjs', await read('runtime/npc-deployment.mjs')],
    ['runtime/navigation.mjs', await read('runtime/navigation.mjs')],
    ['README.md', await read('docs/REMOTE_GAME_BRIDGE.md')],
    ['docs/MISSION_CONTROL.md', await read('docs/MISSION_CONTROL.md')],
    ['docs/NAVIGATION.md', await read('docs/NAVIGATION.md')],
    ['docs/QUARTERS.md', await read('docs/QUARTERS.md')],
    ['docs/NPC_DEPLOYMENT.md', await read('docs/NPC_DEPLOYMENT.md')],
    ['LICENSE', await read('LICENSE')],
  ])
  await mkdir(outputDir, { recursive: true })
  const artifacts = []
  for (const [file, data] of [
    [`ShipOSLocalTelemetry-${modVersion}.zip`, mod],
    [`ShipOS-game-collector-${version}.zip`, collector],
    ['shipos-local-telemetry-mod.zip', mod], // Existing in-app links keep working.
  ]) {
    await writeFile(path.join(outputDir, file), data)
    artifacts.push({ file, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') })
  }
  const manifest = { schema: 'shipos-downloads-v1', version, modVersion, artifacts }
  await writeFile(path.join(outputDir, 'RELEASE-MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n')
  await writeFile(path.join(outputDir, 'SHA256SUMS.txt'), artifacts.map(item => `${item.sha256}  ${item.file}`).join('\n') + '\n')
  return manifest
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = await buildDownloads()
  console.log(`Built mod ${manifest.modVersion} and gaming-PC collector ${manifest.version} downloads.`)
}
