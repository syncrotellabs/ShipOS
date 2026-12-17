# ShipOS 0.2.0-beta.7 stabilization release

Date: 2026-12-17. A stabilization checkpoint, not a claim of completed live-game certification.

- Merged `fix/telemetry-mod-compilation` into `main`, including the missing `VRage` namespace and instance-based contact scanner. Mod version is now **2026.12.17.1** so corrected downloads are distinguishable from the December 16 build.
- Preserved the existing Mission Control, contacts/crew, GPS corridor, ETA-arc, credits and map improvements. No additional gameplay features are introduced in this release.
- Included the Linux tray helper, application-menu shortcut and login autostart while preserving the host's existing service, database and keys.
- Clarified the split-computer setup: paste the connection command into the Windows installer; Git/Node commands are an advanced alternative. Ollama stays on loopback when it shares the ShipOS host.
- Version-consistency checks cover the app, local/hosted servers, installer and mod download links. Automated checks also guard the mod compilation corrections, hostile-grid classification, authenticated downloads and duplicate game-credit prevention.
- Windows installation remains unsigned. A physical Windows world test is still required for AiEnabled spawning, bank changes and extended scanner accuracy. These actions remain explicit, opt-in and locally approved.

## Previous: 0.2.0-beta.6

Date: 2026-12-16. Hosted app and unsigned Windows installer; in-game verification remains a separate step.

- Consolidated Mission control, evidence-based next actions, hireable contacts, and approved AiEnabled NPC deployment.
- Saved GPS travel corridors and two-object distance/ETA arcs with configurable full-speed estimates.
- Sandbox cheats for ledger-only or game-confirmed credits, with durable duplicate prevention.
- Updated helper/collector and telemetry mod 2026.12.16.1 required for game actions. The mod integration awaits a live world test.
- Existing records, bridge keys, and URLs remain compatible. No hosted game-command backchannel.
- Hosted header and Configuration offer an offline Windows installer plus separate mod/collector ZIPs and SHA-256 checksums. Installer supports a complete local setup or a background gaming-PC collector connected to an existing ShipOS computer. Split setup requires one connection command; subsequent upgrades retain the encrypted connection.

See [Mission control guide](MISSION_CONTROL.md).

## Previous: 0.2.0-beta.5

Release date: 2026-09-16

## Highlights

- New one-click Express setup installs every required component, starts ShipOS with Windows, opens the app, and keeps Advanced options available without putting configuration work on ordinary users.
- Express setup enables `ShipOSLocalTelemetry` in the most recently played complete local save. Both save XML files are validated and backed up before replacement, and a running game is never modified.
- The tray helper notices when Space Engineers closes and safely prepares the newest local save for its next session, covering saves created after installation.
- Account-free read/write Storytelling from a paired iPad, Android browser, or another PC on the same trusted LAN.
- Telemetry focus list for the player and tagged friendly grids, with larger map labels and a Refocus control.
- Environment-aware planetary rendering with credited low-resolution NASA imagery for Earthlike, Moon, Mars, icy and Venus-like bodies; unmatched fictional worlds retain procedural textures.
- The Rajdhani display family used by syncrotellabs.com is bundled locally for the ShipOS interface.
- Optional Ollama can run on the gaming PC or a separate trusted-LAN computer; AI targets are restricted to loopback or private IPv4 addresses on port 11434.
- Opt-in in-game ShipOS comms accept addressed `/shipos` and `@ShipOS` chat, ground Ollama replies in a bounded telemetry summary, and return text under the ShipOS chat name. Proactive remarks are off by default and rate-limited when enabled. A dependency-free collector can carry telemetry and replies between a separate Windows gaming PC and ShipOS using one-time-visible, hashed, revocable LAN credentials. The bridge cannot control blocks, ships, inventory, or saves.
- Advanced offline setup retains the concrete Windows, PowerShell, .NET, game-folder, and disk-space readiness report.
- Copyable setup diagnostics and official Microsoft help links. Setup still performs no automatic downloads or firewall changes.
- Start-menu launch and uninstall entries, compact installed uninstaller, rollback-preserving upgrades, and retained local data.
- Installer extraction now accepts Windows ZIP directory entries using either slash style; this was caught by the packaged-binary preflight before publication.
- Public-facing requirements, privacy, support, security, third-party notice, checksums, and website-copy documents.

## Known beta limitations

- The Windows executables are not code-signed.
- A clean second-PC installation and physical iPad/Android validation remain release checks.
- LAN traffic uses unencrypted HTTP and must stay on a trusted private network.
- Optional AI requires a separately installed Ollama service and has not been certified with a specific model package. Remote-LAN prompts are unencrypted and must not leave a trusted private network.
- Live multi-grid fleet telemetry still needs extended in-game validation.
- Inherited visual assets require a final provenance review before broad promotion.
