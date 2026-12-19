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

test('command catalog documents antenna enrollment and all existing map and terminal keys', () => {
  const blocks = reference.groups.find(group => group.id === 'blocks').commands
  const tag = blocks.find(entry => entry.command === '[SHIPOS] in a grid or antenna name')
  assert.ok(tag)
  assert.match(tag.description, /radio\/laser antenna block's CustomName on that same grid/)
  assert.match(tag.description, /HUD display text/)
  assert.match(tag.description, /Each physical grid\/subgrid needs its own tag/)
  assert.match(tag.requires, /not only its HUD text/)
  const keyboard = reference.groups.find(group => group.id === 'keyboard').commands
  for (const command of ['Arrow keys', '+ / = and - / _', 'Enter / Shift+Enter']) assert.ok(keyboard.some(entry => entry.command === command), command)
  assert.match(keyboard.find(entry => entry.command === 'Esc').description, /Comms window/)
})

test('local terminal toggle does not steal typing or contact modal input, while Escape still closes it', async () => {
  const app = await read('src/LocalApp.tsx')
  const start = app.indexOf('    const toggleTerminal = (event: KeyboardEvent) => {')
  const end = app.indexOf("    window.addEventListener('keydown', toggleTerminal)", start)
  assert.ok(start >= 0 && end > start)
  const handlerSource = app.slice(start, end).replace('(event: KeyboardEvent)', '(event)')
  const makeHandler = new Function('Element', 'document', 'setTerminalOpen', 'setComms', `${handlerSource}; return toggleTerminal`)
  class Target {
    constructor(editable = false) { this.editable = editable }
    closest(selector) {
      assert.ok(selector.includes('textarea') && selector.includes('contenteditable'))
      return this.editable ? this : null
    }
  }
  let blockedModal = false
  let terminalOpen = false
  let commsOpen = true
  const handler = makeHandler(Target, { querySelector: selector => {
    assert.ok(selector.includes('.betaDialog[open]') && selector.includes('.shipOsModalBackdrop'))
    return blockedModal ? {} : null
  } }, value => { terminalOpen = typeof value === 'function' ? value(terminalOpen) : value }, value => { commsOpen = value })
  const event = overrides => ({ key: '~', code: 'Backquote', target: new Target(), preventDefault() { this.prevented = true }, ...overrides })
  const normal = event()
  handler(normal)
  assert.equal(terminalOpen, true)
  assert.equal(normal.prevented, true)
  const typing = event({ target: new Target(true) })
  handler(typing)
  assert.equal(terminalOpen, true)
  assert.equal(typing.prevented, undefined)
  blockedModal = true
  handler(event())
  assert.equal(terminalOpen, true)
  handler(event({ key: 'Escape', code: 'Escape', target: new Target(true) }))
  assert.equal(terminalOpen, false)
  assert.equal(commsOpen, null)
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
