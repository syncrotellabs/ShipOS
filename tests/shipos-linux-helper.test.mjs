import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { desktopFiles, shellQuote, unitQuote } from '../scripts/install-linux-helper.mjs'

const pythonAvailable = process.platform === 'linux' && spawnSync('/usr/bin/python3', ['--version']).status === 0
const desktopAvailable = pythonAvailable && spawnSync('/usr/bin/python3', ['-c', 'from gi.repository import GioUnix, GLib']).status === 0 && spawnSync('desktop-file-validate', ['--version']).status === 0

test('Linux desktop integration preserves the server and uses a single managed tray instance', async () => {
  const files = desktopFiles('/path with spaces/ShipOS', '/home/test')
  assert.match(files.service, /Type=dbus\nBusName=com\.echoboard\.ShipOS/)
  assert.match(files.service, /ExecStart=\/usr\/bin\/python3 "\/path with spaces\/ShipOS\/runtime\/linux_helper\.py" --tray/)
  assert.match(files.menu, /Name=ShipOS\n/)
  assert.match(files.menu, /Exec="\/home\/test\/\.local\/bin\/shipos" --open/)
  assert.match(files.autostart, /--tray/)
  assert.doesNotMatch(files.launcher, /server\.mjs|shipos\.sqlite|bridge.*token|ollama.*stop/)
  assert.equal(shellQuote("a'b"), "'a'\\''b'")
  assert.equal(unitQuote('/path%/$name'), '"/path%%/$$name"')
  assert.throws(() => desktopFiles('/bad\npath', '/home/test'))
  assert.throws(() => desktopFiles('/repo', '/home/bad%path'))
  const helper = await readFile(new URL('../runtime/linux_helper.py', import.meta.url), 'utf8')
  assert.match(helper, /Quit tray helper \(keep ShipOS running\)/)
  assert.doesNotMatch(helper, /shell=True|write_text|write_bytes/)
})

test('Linux tray protocol and status tests pass', { skip: !pythonAvailable }, () => {
  execFileSync('/usr/bin/python3', ['-B', '-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_linux_helper.py'], { cwd: new URL('../', import.meta.url), stdio: 'pipe' })
})

test('Desktop entries are valid and decode paths containing spaces and shell metacharacters', { skip: !desktopAvailable }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'shipos-desktop-test-'))
  try {
    const home = path.join(directory, 'user with "quotes" $money `ticks` \\slash')
    await mkdir(path.join(home, '.local/bin'), { recursive: true })
    await writeFile(path.join(home, '.local/bin/shipos'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    const files = desktopFiles('/repo/ShipOS', home)
    const filename = path.join(directory, 'shipos.desktop')
    await writeFile(filename, files.menu)
    execFileSync('desktop-file-validate', [filename], { stdio: 'pipe' })
    const decoded = execFileSync('/usr/bin/python3', ['-c', 'from gi.repository import GioUnix, GLib; import sys; entry=GioUnix.DesktopAppInfo.new_from_filename(sys.argv[1]); print(GLib.shell_parse_argv(entry.get_commandline())[1][0])', filename], { encoding: 'utf8' }).trim()
    assert.equal(decoded, path.join(home, '.local/bin/shipos'))
  } finally { await rm(directory, { recursive: true, force: true }) }
})
