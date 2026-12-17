import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile, rename, lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
export const shellQuote = value => "'" + value.replaceAll("'", "'\\''") + "'"
export const desktopQuote = value => '"' + value.replaceAll('\\', '\\\\\\\\').replaceAll('"', '\\\\"').replaceAll('`', '\\\\`').replaceAll('$', '\\\\$').replaceAll('%', '%%') + '"'
export const unitQuote = value => '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%').replaceAll('$', () => '$$') + '"'

export function desktopFiles(installRoot, home) {
  if ([installRoot, home].some(value => /[\r\n\0]/.test(value))) throw Error('Unsupported installation path.')
  if (home.includes('%')) throw Error('Desktop launchers do not support a percent sign in the home directory path.')
  const launcher = path.join(home, '.local/bin/shipos')
  const icon = path.join(home, '.local/share/icons/hicolor/scalable/apps/shipos.svg').replaceAll('\\', '\\\\')
  const helper = path.join(installRoot, 'runtime/linux_helper.py')
  const command = desktopQuote(launcher)
  return {
    launcher: `#!/bin/sh\n# ShipOS development installation: keep using the existing checkout and data.\nsystemctl --user import-environment DISPLAY XAUTHORITY XDG_CURRENT_DESKTOP\nsystemctl --user reset-failed shipos-tray.service >/dev/null 2>&1\nsystemctl --user start shipos-tray.service || exit 1\nexec /usr/bin/python3 ${shellQuote(helper)} "$@"\n`,
    menu: `[Desktop Entry]\nVersion=1.0\nType=Application\nName=ShipOS\nComment=Space Engineers telemetry, mission control and local AI\nExec=${command} --open\nIcon=${icon}\nTerminal=false\nStartupNotify=false\nCategories=Game;\nKeywords=Space Engineers;telemetry;Ollama;missions;\nActions=Telemetry;Missions;Tray;\n\n[Desktop Action Telemetry]\nName=Open Telemetry\nExec=${command} --open\n\n[Desktop Action Missions]\nName=Open Mission Control\nExec=${command} --missions\n\n[Desktop Action Tray]\nName=Show tray helper\nExec=${command} --tray\n`,
    autostart: `[Desktop Entry]\nVersion=1.0\nType=Application\nName=ShipOS Tray Helper\nComment=Keep ShipOS controls in the system tray\nExec=${command} --tray\nIcon=${icon}\nTerminal=false\nStartupNotify=false\nNoDisplay=true\nX-GNOME-Autostart-enabled=true\n`,
    service: `[Unit]\nDescription=ShipOS desktop tray helper\nPartOf=graphical-session.target\nStartLimitIntervalSec=30\nStartLimitBurst=3\n\n[Service]\nType=dbus\nBusName=com.echoboard.ShipOS\nExecStart=/usr/bin/python3 ${unitQuote(helper)} --tray\nEnvironment=PYTHONDONTWRITEBYTECODE=1\nRestart=on-failure\nRestartSec=3\nTimeoutStopSec=10\nUMask=0077\n`,
  }
}

async function install() {
  if (process.platform !== 'linux') throw Error('This helper is for Linux. Use the Windows installer on the gaming PC.')
  execFileSync('/usr/bin/python3', ['-c', "import gi; gi.require_version('Gtk', '3.0'); gi.require_version('AyatanaAppIndicator3', '0.1'); from gi.repository import Gtk, GLibUnix, AyatanaAppIndicator3"], { stdio: 'pipe' })
  if (execFileSync('systemctl', ['--user', 'show', 'shipos.service', '-p', 'LoadState', '--value'], { encoding: 'utf8' }).trim() !== 'loaded') throw Error('Set up shipos.service first. This installer preserves the existing server and database configuration.')
  await readFile(path.join(root, 'dist/index.html'))
  const home = homedir(), files = desktopFiles(root, home)
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, '-')
  const entries = [
    [path.join(home, '.local/bin/shipos'), files.launcher, 0o755],
    [path.join(home, '.local/share/applications/shipos.desktop'), files.menu, 0o644],
    [path.join(home, '.config/autostart/shipos.desktop'), files.autostart, 0o644],
    [path.join(home, '.config/systemd/user/shipos-tray.service'), files.service, 0o644],
    [path.join(home, '.local/share/icons/hicolor/scalable/apps/shipos.svg'), await readFile(path.join(root, 'runtime/shipos.svg')), 0o644],
  ]
  for (const [filename, content, mode] of entries) {
    await mkdir(path.dirname(filename), { recursive: true })
    try {
      const existing = await lstat(filename)
      if (!existing.isFile()) throw Error(`Refusing to replace a non-regular file: ${filename}`)
      if (!Buffer.from(await readFile(filename)).equals(Buffer.from(content))) await writeFile(`${filename}.previous-${stamp}`, await readFile(filename), { mode, flag: 'wx' })
    } catch (error) { if (error.code !== 'ENOENT') throw error }
    const temporary = `${filename}.install-${process.pid}`
    await writeFile(temporary, content, { mode, flag: 'wx' })
    await rename(temporary, filename)
  }
  execFileSync('desktop-file-validate', [path.join(home, '.local/share/applications/shipos.desktop'), path.join(home, '.config/autostart/shipos.desktop')], { stdio: 'inherit' })
  execFileSync('systemd-analyze', ['--user', 'verify', path.join(home, '.config/systemd/user/shipos-tray.service')], { stdio: 'inherit' })
  execFileSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'inherit' })
  try { execFileSync('update-desktop-database', [path.join(home, '.local/share/applications')], { stdio: 'pipe' }) } catch { /* Optional menu cache; desktop files remain valid. */ }
  try { execFileSync('gtk-update-icon-cache', ['-f', '-t', path.join(home, '.local/share/icons/hicolor')], { stdio: 'pipe' }) } catch { /* The SVG remains available without a cache. */ }
  execFileSync(path.join(home, '.local/bin/shipos'), ['--tray'], { stdio: 'inherit' })
  console.log('Installed ShipOS application-menu shortcut, tray helper and login autostart. Existing server, data, bridge keys and Ollama settings were preserved.')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  install().catch(error => { console.error(error.message); process.exitCode = 1 })
}
