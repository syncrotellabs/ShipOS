# Privacy

ShipOS 0.2.0-beta.5 is local-first software. It has no advertising SDK, analytics service, subscription check, cloud AI, or automatic update service. The optional Echoboard telemetry relay is disabled until the player supplies a relay key and explicitly enables it.

## Data stored locally

The gaming PC stores Storytelling records, device grants, settings, and bounded telemetry history in `%LOCALAPPDATA%\ShipOS\Data\shipos.sqlite`. Backups and recovery snapshots are stored alongside that database; diagnostic logs are stored in `%LOCALAPPDATA%\ShipOS\Logs`.

The Space Engineers world mod writes its latest telemetry packet under the current Windows user's Space Engineers data directory. ShipOS reads that local file. Optional chat replies and specifically approved crew/credit requests use bounded local request/result files; game actions require explicit local-player approval. Express setup can enable the mod in the latest local save while the game is closed; it backs up both changed save files under `%LOCALAPPDATA%\ShipOS\Data\save-backups` first. Advanced setup can disable this behavior.

In the installer's gaming-PC collector mode, the private-LAN URL and a Windows-current-user-encrypted bridge key are saved under `%LOCALAPPDATA%\ShipOS\Data\bridge-connection.txt`. The helper decrypts the key for its child collector through environment variables, never command-line arguments. Updates retain the connection; changing back to local-app mode retains an encrypted backup. Uninstall retains this data, so revoke the connection on the ShipOS host if the gaming PC is retired. No connection key is included in the public installer. LAN transport remains unencrypted and requires a trusted private network.

## Local-network sharing

Sharing is off by default. If the player enables it, ShipOS serves the selected private network address over unencrypted HTTP. Paired devices can view telemetry and read/write the shared mission workspace. Administrative settings remain restricted to the gaming PC. Pair only devices and people you trust, and revoke devices you no longer use.

If Space Engineers runs on a second computer, the player can separately create a revocable gaming-PC bridge key. The collector on that computer sends live telemetry and addressed ShipOS chat text to the selected private ShipOS address and receives bounded chat replies or locally authorized NPC/credit requests. Each game action requires in-game approval. Result receipts include request/world/session identifiers and an NPC entity ID or before/after bank balances; they are stored locally to prevent duplicate actions and are not uploaded to the hosted relay. ShipOS stores the key's SHA-256 hash; the raw key is displayed once and remains visible to the user who runs the copied command. This LAN bridge does not send data to syncrotellabs.

## Optional AI

AI is disabled by default. If the player configures Ollama on this PC or another private-LAN computer, ShipOS sends the requested story prompt and relevant local context to that computer over unencrypted HTTP. If the player separately enables in-game ShipOS comms, addressed `/shipos` or `@ShipOS` chat text and a concise current-telemetry context are also sent to that Ollama computer; optional proactive requests use the same path and are off by default. ShipOS accepts only loopback or a private IPv4 address and never sends these prompts to syncrotellabs. Restrict the Ollama firewall rule to the trusted Private network—preferably to the gaming PC's source address—and never port-forward port `11434`. The privacy behavior of the separately installed Ollama service is controlled by that software, not ShipOS.

## Optional hosted telemetry

When explicitly enabled, the gaming PC sends live Space Engineers packets to `shipos.echoboardhq.com` over HTTPS. Packets can contain world and ship names, coordinates, velocity, orientation, systems status, nearby contacts, and saved GPS names/coordinates. They do not include WordPress passwords, Storytelling records, Ollama prompts, browser history, or game-control commands. The hosted service keeps at most 1,000 packets / 32 MB. Full packets and hosted mission records are accessible only to the verified `echoboard` WordPress administrator account, which can revoke upload keys; disabling locally erases the raw key from the local settings database.

The owner has enabled an anonymous public flight display. Its separately filtered feed includes ship/contact/GPS labels, exact XYZ, velocity/orientation, planet information, current destination and cruise-speed ETA, artificial horizon and synthetic terrain/FLIR measurements. These labels and coordinates are intentionally public; do not put private information in them. It excludes mission and personnel records, bed assignments, finances, AI conversations, block/system details, notes, world/session identifiers and connection settings. The last known flight snapshot and course remain public when the game disconnects or the relay is disabled. Disabling uploads does not erase an already published snapshot. Public visitors cannot change routes, records or game state.

From beta.9, the same enabled relay also synchronizes the active flight-path destination (name, identifier, type and XYZ coordinates) and planned cruise speed in both directions. The hosted service persistently stores one current plan per world, separate from mission records. The hosted `echoboard` owner and authorized local editors can change it; public viewers see only the current display projection. The collector carries a bounded display envelope to tagged in-game LCDs. No Ollama prompts, mission notes, crew actions or credit approvals travel through this navigation channel. The local cache retains the last known plan for a disconnected display; failed offline edits are not queued.

Outside this opt-in relay, ShipOS does not transmit gameplay, Storytelling records, device identifiers, crash reports, or usage analytics to syncrotellabs. If a player voluntarily emails a support report, they should review and redact it before sending. Relay keys, pairing links, story backups, and diagnostic logs should not be posted publicly.
