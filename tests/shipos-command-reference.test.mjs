import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import reference from '../runtime/command-reference.json' with { type: 'json' }
import { gameCommandHelp, isHelpRequest } from '../runtime/command-reference.mjs'
import { commandHelpFile, renderCommandHelp } from '../scripts/generate-command-help.mjs'

const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8')

test('one command catalog covers chat, tags and shortcuts and fits the game reply budget', () => {
  assert.deepEqual(reference.groups.map(group => group.id), ['chat', 'blocks', 'keyboard'])
  for (const group of reference.groups) {
    assert.equal(new Set(group.commands.map(entry => entry.command)).size, group.commands.length)
    for (const entry of group.commands) {
      assert.ok(entry.command && entry.description && entry.requires)
      assert.ok(Array.isArray(entry.aliases))
      if (group.id === 'chat') assert.ok(gameCommandHelp.includes(`${entry.command} - ${entry.help}`))
    }
  }
  assert.ok(gameCommandHelp.join('\n').length <= 800, 'Legacy chat replies must not truncate the list')
  assert.ok(gameCommandHelp.every(line => line.length <= 240), 'Each local help line must fit game chat')
  for (const message of ['help', 'HELP', '  Help  ', 'help crew', 'help\tcredits']) assert.equal(isHelpRequest(message), true)
  for (const message of ['', 'helpful', 'status', 'please help', 'crew approve']) assert.equal(isHelpRequest(message), false)
})

test('generated game help stays synchronized and runs before crew handling or the AI queue', async () => {
  assert.equal(await readFile(commandHelpFile, 'utf8'), renderCommandHelp(), 'Run pnpm commands after changing the catalog')
  const mod = await read('public/shipos/addons/shipos-local-telemetry-mod/ShipOSLocalTelemetry/Data/Scripts/ShipOSLocalTelemetry/ShipOSLocalTelemetrySession.cs')
  const start = mod.indexOf('private void OnMessageEntered')
  const handler = mod.slice(start, mod.indexOf('private static bool TryExtractShipOsMessage', start))
  assert.ok(handler.indexOf('sendToOthers = false') < handler.indexOf('ShipOSCommands.TryHelp'))
  assert.ok(handler.indexOf('ShipOSCommands.TryHelp') < handler.indexOf('HandleCrewChat'))
  assert.ok(handler.indexOf('ShipOSCommands.TryHelp') < handler.indexOf('_pendingChatRequestId'))
  assert.match(handler, /foreach \(string line in helpLines\) MyAPIGateway.Utilities.ShowMessage/)
})

test('command drawer defaults closed, is shared by both pages, and packaged runtimes include the catalog', async () => {
  const ui = await read('src/CommandReference.tsx')
  assert.match(ui, /import reference from '\.\.\/runtime\/command-reference\.json'/)
  assert.match(ui, /<details className="betaCommandReference">/)
  assert.doesNotMatch(ui, /<details[^>]*\bopen\b/)
  assert.match(ui, /reference\.groups\.map/)
  const page = await read('src/ShipOSPage.tsx')
  assert.match(page, /<summary>Configuration[\s\S]*?<CommandReference \/>/)
  for (const file of ['scripts/build-installer.mjs', 'scripts/build-installer.ps1', 'installer/Setup.cs']) {
    assert.ok((await read(file)).includes('command-reference.json'), file)
    assert.ok((await read(file)).includes('command-reference.mjs'), file)
  }
})
