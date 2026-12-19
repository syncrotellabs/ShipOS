# ShipOS local telemetry mod

## Antenna fleet identity (mod 2026.12.19.1)

Place `[ShipOS]` in the block name of a radio or laser antenna physically on the grid to keep it enrolled even when the game resets the grid's name to `Subgrid`. Radio HUD text provides its display name; a laser antenna uses its block name. Meaningful tagged grid names still take precedence. See **Tagged friendly fleet** below for examples and selection rules. Install the updated mod with the game closed, then reload the world. No new collector protocol is required.

## Armada communications (mod 2026.12.18.1)

This release adds `/shipos hail <grid-id> <message>` to in-game help. ShipOS beta.19 resolves the selected vessel's telemetry and Covenant mission through the existing local AI bridge. Update the Windows collector for queued-chat protection. This is ship-addressed display text and AI context, not NPC execution or autopilot. Existing `[ShipOS]` grid-name tagging and telemetry remain compatible.

## Named block damage alarms (mod 2026.12.17.5)

The existing non-functional terminal-block count now includes up to 64 block names and string entity IDs per grid, sorted by ID. ShipOS displays these alongside the master alarm. Counts above the cap remain accurate and the app identifies names not included. Custom names are used where available, with a definition/name fallback; labels are limited to 160 characters and control characters are replaced with spaces.

This uses the same `IsFunctional` condition as before: unfinished or broken terminal blocks can trigger it; merely switched-off or unpowered healthy blocks do not. Armor damage, cosmetic damage above the functional threshold, and mechanical subgrids outside the reported grid are not added to this scan. Install the updated mod with Space Engineers closed, then reload the world. The app needs the beta.13 update; older mods remain count-only. No new collector protocol is required.

## Bed detection (mod 2026.12.17.5)

The controlled ship now reports supported beds to **Mission control → Quarters** every ten seconds. Mechanical subgrids are included; connector- and landing-gear-docked ships are not. Names are not used to guess block types. Sections, labels and crew/passenger berth owners are ShipOS records and do not alter blocks or NPC behavior. Install with the game closed, reload the world, and take control of a cockpit for the first scan. See `docs/QUARTERS.md` in the download for supported definitions and limitations.

Mod **2026.12.17.5** adds optional AiEnabled helper deployment and sandbox credits. Both require a request from the local ShipOS administrator plus approval by the local player in a single-player world. Use `/shipos crew approve` or `/shipos credits approve`; replace `approve` with `cancel` to decline. The updated helper/collector transports bounded request/result files. AiEnabled is optional for telemetry and credits. See [the mission guide](../../../../docs/MISSION_CONTROL.md). Actual AiEnabled spawning and credit changes still require live game validation on the gaming PC.

The supported beta telemetry source is a local world mod; no plugin loader, cloud service, or programmable block is required. Mod `2026.12.17.5` improves hostile-grid IFF, adds ShipOS LCD commands, and retains the opt-in, local-only ShipOS chat bridge.

It reads the controlled character or cockpit and writes `Storage/ShipOSLocalTelemetry.latest.json` in Space Engineers' application-data folder every two simulation seconds. Nearby contact scans run every ten simulation seconds. All loaded planets are reported with their game identity and real center/radius.

Character and cockpit telemetry include position, velocity, gravity, orientation, and planetary altitude when available. The player's saved Space Engineers GPS fixes are included as pinned map contacts, whether or not they are currently shown on the game HUD. The character surface altitude is derived from the closest planet surface; the cockpit value uses the game's elevation API. The 30-sample forward terrain scanner is cockpit-only, within 12 km AGL. This is terrain elevation, not thermal imagery or autopilot.

The mod stores `ShipOS.world-id.txt` in world storage to keep separate stories across saves. Save the world after first use. A copied save also copies this identity; remove that file from the copied world's ShipOS storage before loading it if you want an independent story.

## Contact IFF (mod 2026.12.17.5)

Nearby grids now use Space Engineers' own per-block ownership relationship (`Owner`, `FactionShare`, `Friends`, `Neutral`, or `Enemies`) before falling back to the grid owner/faction list. This correctly identifies hostile unfactioned grids that the older faction-only check reported as neutral. Any block the game reports as `Enemies` makes the grid hostile; mixed ownership is therefore treated conservatively as a threat.

Each grid contact includes the IFF source and sampled block counts in telemetry for diagnosis. ShipOS inspects at most 1,024 evenly sampled block entities per grid and caches the result for the current packet. Unowned grids remain neutral. Names, antenna text, and manually assigned ShipOS factions never promote a contact to hostile automatically.

Reload the world after updating the mod. The Telemetry diagnostics panel should report mod `2026.12.19.1`.

## ShipOS LCD commands (mod 2026.12.17.5)

Rename a text panel so its name contains `[SHIPOS]` (case-insensitive), then put a command on the first non-empty line of that panel's **Custom Data**. The mod updates tagged panels on owned or faction-friendly loaded grids every two seconds. It does not require a programmable block.

Available LCD commands:

- `navigation` or `location` — shows the active shared destination, flight path and cruise ETA; with no active route, shows grid-origin XYZ to two decimals. Navigation needs the updated host and collector, not AI.
- `coordinates` — always shows XYZ to two decimals, even while a route is active.

Example panel name: `Bridge Navigation [SHIPOS]`

Example Custom Data:

```text
location
```

An empty or unknown command displays help directly on the panel. The mod switches a tagged panel to text-and-image mode but preserves its other text formatting.

## In-game ShipOS comms (mod 2026.12.17.5)

Type **`/shipos help`** to list commands. Bare `/shipos` and `@ShipOS help` also work. Help is built into this mod, works while an AI request is pending, and needs neither Ollama nor a connected helper. The full reference, including LCD/grid tags and browser shortcuts, lives in **Configuration → Commands & shortcuts** in ShipOS. Older installed mods can get `help` through the updated, connected ShipOS host instead.

After configuring Ollama and enabling **In-game ShipOS comms** in the local app, use one of these addressed commands:

- `/shipos status`
- `/shipos <message>`
- `@ShipOS <message>`

The mod suppresses the addressed command from ordinary player chat and writes one bounded request to `Storage/ShipOSLocalTelemetry.chat-request.txt`. The local helper combines it with a concise current-telemetry context, calls the configured Ollama computer, and writes a short-lived response to `Storage/ShipOSLocalTelemetry.chat-reply.txt`. The mod displays that response under the `ShipOS` chat name and deletes the reply file. Session and world IDs prevent a reply from an old game session from being replayed.

Optional proactive telemetry remarks are off by default and are rate-limited in the app. This bridge exchanges text only. It has no block actions, terminal control, inventory mutation, steering, save editing, internet listener, or hosted-relay command path.

When Space Engineers and ShipOS run on different computers, `runtime/game-bridge.mjs` watches these same storage files on the Windows gaming PC and exchanges telemetry/chat with an authenticated, revocable private-LAN endpoint on the ShipOS computer. See `docs/REMOTE_GAME_BRIDGE.md` in the repository.

## Tagged friendly fleet

Add `[ShipOS]` anywhere in either the **grid name** (Info tab), a **radio antenna's block name**, or a **laser antenna's block name** on that grid. The tag is case-insensitive. An antenna block tag keeps the grid enrolled even if the game resets its grid name to `Subgrid`. LCDs, beacons, groups, and HUD text alone do not opt a grid into fleet telemetry. Each separate grid/subgrid needs its own grid-name tag or a tagged antenna physically on that grid; an antenna on a docked or rotor-connected neighbor does not enroll it.

For a radio antenna, use a block name such as `[ShipOS] Fleet antenna` and set its **HUD text** to the fleet name you want, such as `CSFC Wayfarer`. For a laser antenna/dish, name the block `[ShipOS] CSFC Wayfarer`: the laser interface has no separate HUD-text property. Neither power nor active broadcasting is required for this local mod to read the tag.

Names resolve in this order:

1. A meaningful, explicitly tagged grid name wins. Names that are only `Subgrid`, a numbered `Subgrid` variant, or the tag itself can use the antenna fallback.
2. Otherwise, a tagged antenna is preferred. Its radio HUD text is used when nonblank, with the antenna block name as fallback. A grid already explicitly tagged as `Subgrid` can also use an untagged antenna's label.
3. For multiple candidates, tagged antennas take priority, then antennas with nonblank radio HUD text, then the lowest stable antenna block ID. This avoids names flickering with enumeration order.

The emitted fleet name always includes `[ShipOS]` and is limited to 160 characters; the raw `grid` field keeps the actual grid name, and the `se-…` grid identity never changes merely because its label changes. ShipOS does not rename game objects or alter antenna settings. The radio/laser distinction follows Keen's [radio antenna API](https://keensoftwarehouse.github.io/SpaceEngineersModAPI/api/Sandbox.ModAPI.Ingame.IMyRadioAntenna.html) and [laser antenna API](https://keensoftwarehouse.github.io/SpaceEngineersModAPI/api/Sandbox.ModAPI.Ingame.IMyLaserAntenna.html).

The mod includes only owned grids or grids whose major owners are all friendly by game faction relations. Mixed hostile/neutral ownership, unowned grids, and unresolved ownership do not qualify. Names, tags, antenna broadcasts, and manually edited map IFF cannot grant friendly status.

The Focus dropdown lists Player first, then eligible grids sorted by name; IDs distinguish identical names. Selecting a grid centers the map and displays its own position, velocity, gravity, orientation, altitude, battery charge, cargo-container fill and terminal-block condition. Missing systems are not reported as zero. Refocus returns the camera to the selected subject after panning. Removing every qualifying tag, losing friendly ownership, destruction or unloading removes that grid from live reports. Fleet telemetry retains its last-known observation and marks it stale; absence is not proof of destruction.

Grid and antenna discovery runs every ten simulation seconds; readings, tag/HUD text, physical-grid membership, and eligibility checks run every two. Newly built antennas appear at the next discovery pass, while changed names, removed tags, and closed/moved cached antennas are checked on the next packet. Antenna references are cleared and refreshed on discovery and world unload, so the mod does not rescan every grid's blocks on every packet. All loaded grids are eligible regardless of the nearby-contact range; unloaded grids cannot transmit. The nearest 128 eligible grids are included with an overflow notice. Grid-name tagging requires no antenna or internet relay. This local single-player feature does not change game ownership, names, or controls.

Grid altitude uses the **grid origin**, not lowest hull clearance; its orientation uses grid axes. Battery percentage is weighted by capacity; cargo covers cargo-container inventories only, not production queues/reactor fuel. Fleet grids do not run the cockpit terrain raycast fan. Ordinary map contacts remain visible separately; the tag gates detailed fleet telemetry and the dropdown, not general radar contacts.

Run the included installer script or use ShipOS Setup, add **ShipOSLocalTelemetry** to the save's Mods list, and reload the world. The running game must reload after every mod update. ShipOS itself reads the file directly; there is no separate port-8795 bridge.

For an iPad, use the ShipOS tray menu's pairing QR and a trusted local network. Do not forward the service to the internet.
# Navigation display update

Mod **2026.12.17.5**: update the Windows collector as well, then reload the world. `[SHIPOS]` LCDs with `location` or `navigation` in Custom Data display the active shared destination, flight path and cruise ETA, or coordinates when no route is active. `coordinates` stays XYZ-only. `/shipos nav` reports navigation without AI. See [navigation setup](docs/NAVIGATION.md). This is display-only, not autopilot.
