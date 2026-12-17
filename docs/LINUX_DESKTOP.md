# Linux desktop helper

The Linux helper integrates an existing local ShipOS installation with the application menu and system tray. It uses the development checkout directly, so local development continues to update the same app. It does not copy or reset the database, rotate bridge keys, change Ollama, or modify firewall rules.

## Install on an existing host

Requirements: a built local app (`pnpm build`), the existing per-user `shipos.service`, Python 3 with PyGObject, GTK 3, Ayatana AppIndicator, systemd user services, and desktop-file-utils. Tested on this XFCE/X11 host. No packages or root-level services are installed automatically.

```sh
node scripts/install-linux-helper.mjs
```

This installs:

- `~/.local/bin/shipos`: launcher for the existing checkout.
- `~/.local/share/applications/shipos.desktop`: **ShipOS** in the application menu, with Telemetry and Mission Control actions.
- `~/.config/autostart/shipos.desktop`: tray helper at graphical sign-in.
- `~/.config/systemd/user/shipos-tray.service`: a single D-Bus-managed helper instance.
- `~/.local/share/icons/hicolor/scalable/apps/shipos.svg`: helmet icon.

Existing integration files are backed up beside their replacements when changed. The existing `shipos.service` is never rewritten or restarted by installation. Keep the checkout at its installed path, or rerun this installer from its new location.

## Daily use

Launch **ShipOS** from the application menu to start the existing server if needed and open Telemetry in your default browser. Right-click the helmet tray icon for Telemetry, Mission Control, data/backups, recent service logs, and start/restart/stop controls. Quitting only the tray helper leaves the server, collector connection, and Ollama running. Stopping the **ShipOS service** interrupts the Windows game connection; the menu labels this explicitly.

The tray checks only the loopback ShipOS status API, keeps its local session cookie in memory, refuses redirects, and never exposes a new network listener. **AI configured** describes the selected model; it is not a continuous model-generation test. **Game: connected** requires fresh game telemetry, not merely a running server. This host is still required to remain awake for the Windows collector to reach it.

```sh
shipos --open
shipos --missions
shipos --tray
systemctl --user status shipos.service shipos-tray.service
journalctl --user -u shipos-tray.service -n 50
```

To disable tray autostart, uncheck **ShipOS Tray Helper** in the desktop's Session and Startup settings. This does not disable the separately configured background ShipOS server.
