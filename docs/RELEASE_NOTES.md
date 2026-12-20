# ShipOS 0.2.0-beta.26 — automatic berths and bigger personalities

Date: 2026-12-20. Web/helper update; telemetry mod **2026.12.20.1** is unchanged. Refresh both local and hosted app tabs after updating.

- Covenant bookings prefer Medical beds for patients and Passenger beds for other travelers, then use spare Crew bunks as shared overflow. Captain’s quarters, existing owners, stale/damaged beds and overlapping reservations stay protected. Medical work still requires a qualified hired doctor. Crew cards include **Available for overflow**, without changing their Crew designation.
- **Quarters & care → Auto-assign passengers & patients** assigns eligible registered travelers outside bookings to suitable beds on the selected ship, with patients first for overflow. It preserves existing assignments, skips active bookings and closed traveler records, and reports any remaining capacity shortfall. The action saves once through the existing revisioned private synchronization; it does not run automatically on page load.
- Active bookings appear on their reserved bed cards with traveler portraits, names, route and pickup/aboard status. These remain route-scoped reservations, released on completion/cancellation, not permanent owners or detected physical occupancy. Non-overlapping trips can reuse a bunk.
- Covenant contact-card portraits grow from 112 to 168 px, profile portraits from 144 to 224 px, and bed portraits from 80 to 128 px. Responsive cards give the characters more room without changing telemetry styling.
- No NPC movement, game credit transfer, changed qualifications, or public access to private personnel records is added. See [Quarters](QUARTERS.md).

# ShipOS 0.2.0-beta.25 — hover labels and individual GPS visibility

Date: 2026-12-20. Web/helper update; telemetry mod **2026.12.20.1** is unchanged.

- Telemetry and Fleet maps default to **On hover** labels. **Show all** displays all visible contact names; **Existing filters** retains the previous label policy and numpad 5. Selected/focused and pinned names remain visible. Hover identifies a marker; click opens its existing details (public viewers receive only public details).
- Enrolled fleet contacts use purple dots, including on the public read-only chart. Custom defense-envelope colors remain unchanged. The active ship retains its heading indicator.
- A searchable **GPS points** checklist below each space map controls every current GPS marker. Choices persist per browser and world, across refreshes and packet updates. Numpad 6 remains the GPS master switch; checking a point re-enables it. GPS records, courses and corridor geometry are never deleted or edited by these display controls. New GPS points are visible by default; crowded points can still share a numbered crosshair.
- Surface Navigation excludes asteroids, planetary bodies and contacts more than 12 km above the local terrain reference. Out-of-view courses remain saved and can be viewed on Telemetry. See [Surface Navigation](SURFACE_NAVIGATION.md) for the reference-height limitation.
- Public viewers can change their own display preferences, not mission records or navigation. Only a fleet-membership marker flag is added to the public data allowlist; private fleet/personnel records remain protected.

# ShipOS 0.2.0-beta.24 — surface navigation

Date: 2026-12-20. New **Surface navigation** page in local, hosted-owner and public read-only flight views. Update the gaming PC to telemetry mod **2026.12.20.1**, then reload the world. Old mods remain compatible but cannot supply terrain surveys. The collector connection protocol is unchanged.

- Top-down shaded relief, contours, north-up/heading-up orientation, 2/4/8 km map widths, nearby GPS/contact crosshairs, shared-course overlay and a 2 km terrain-ahead profile. Existing space/fleet maps are unchanged.
- Bounded active-ship survey in planetary gravity below 12 km AGL. Surface-model estimates and physics-confirmed points are distinguished; incomplete areas remain unknown. Cached terrain is faded, timestamps are inspectable, and elevations are explicitly relative to planetary average radius.
- World/planet-isolated, bounded SQLite survey cache, incremental telemetry-relay catch-up and explicit public read-only projection. Private Covenant records and settings remain owner-only.
- TypeScript/server tests and C# 5 game-API-double checks cover geometry, missing terrain, persistence, query budgets, standby states and privacy. Full in-game API/performance validation remains a gaming-PC check; this is not a collision-avoidance, landing or autopilot system. See [Surface Navigation](SURFACE_NAVIGATION.md).

# ShipOS 0.2.0-beta.23 — medical berth protection and doctor eligibility

Date: 2026-12-20. Web/helper update; no telemetry-mod or gaming-PC collector update is required. Mod **2026.12.19.1** remains compatible.

- Medical bed cards show patient-work guidance instead of the ordinary passenger toggle. The toggle cannot silently repurpose a Medical bed; changing its purpose requires **Edit bed**. Unowned Medical beds count automatically when functional, freshly scanned and not reserved on overlapping bookings.
- Quarters explains that section names organize beds, while each bed's designation determines work capacity.
- **People & hiring** marks doctor-qualified contacts and explains whether a profile meets patient-transfer and medevac staffing requirements. Medical support remains a separate role; no qualifications, employment or bookings are changed by this update.
- Missing-doctor messages identify the required recorded specialty or qualification. Existing ownership, freshness, damage and reservation checks remain intact. Refresh open app tabs after updating.

# ShipOS 0.2.0-beta.22 — consistent planetary map positions

Date: 2026-12-20. Web/helper update; no telemetry-mod or gaming-PC collector update is required. Mod **2026.12.19.1** remains compatible.

- Local, fleet and public charts use the same coordinate scale. Live telemetry history no longer compresses distant planets inward or changes their positions relative to GPS points, vessels and travel corridors.
- Tactical planet sizing affects marker size only, never a planet or moon's center. Moon guide radii retain their actual separation.
- Saved coordinates, courses, missions and private synchronization are unchanged. Refresh open app tabs after updating.

# ShipOS 0.2.0-beta.21 — passenger beds, fleet names and styled Comms windows

Date: 2026-12-20. Web/helper update; mod **2026.12.19.1** remains compatible. Update both local and hosted ShipOS before synchronizing the new saved bed settings.

- Each bed card has an explicit **Available for passengers** checkbox. Checking an empty berth designates it Passenger; unchecking removes it from new passenger offers without cancelling existing bookings. Existing Passenger designations remain compatible. Owners, damaged beds, stale scans, and overlapping reservations still protect capacity.
- Booking requirements explain why beds are unavailable instead of showing only a generic berth requirement.
- Explicit vessel-replacement maintenance can transfer a verified, matching bed layout to a tagged replacement ship, preserve sections, labels, owners and active reservations, and retire the old accommodation listing. It requires a pre-change backup and revision-checked save; telemetry never merges similarly named ships automatically.
- Detached Comms/AI windows resolve stylesheets and fonts against the parent app without a blocked base tag, while retaining live stylesheet updates and the existing security policy.
- Fleet telemetry's Armada overview exposes **Map display name / callsign** with **Save name**. The alias follows the vessel across map labels, contact details and focus controls without renaming the game grid. Already-public contacts display the same alias; private vessel records remain owner-only.

# ShipOS 0.2.0-beta.20 — antenna identity, GPS groups and detached chat

Date: 2026-12-19. Antenna-based enrollment requires mod **2026.12.19.1**, installed with Space Engineers closed followed by a world reload. The existing collector protocol is unchanged. Detached AI/chat windows run on the local ShipOS host; hosted game commands remain disabled.

- Fleet telemetry accepts `[ShipOS]` in a grid name or a radio/laser antenna block name on that physical grid. A meaningful tagged grid name wins; generic `Subgrid` names fall back to radio HUD text or antenna name. Laser antennas use their block name. Stable grid IDs, ownership checks, world scoping and last-known records are preserved; no game object is renamed.
- Same-grid antenna references are discovered every ten simulation seconds, with names, tags, closure and grid membership rechecked on every two-second packet. Docked or mechanically connected neighboring antennas cannot enroll another grid.
- Crowded GPS points group into numbered crosshairs at the current zoom. The group picker preserves individual names and exact coordinates; grouping is optional and visual only. Selected/focused points and the shared navigation destination remain individually visible. Saved GPS records, courses and corridors are not merged or rewritten.
- Local Comms can open in a separate chat window, retaining authenticated local access and selected-vessel context. AI output remains a draft until explicitly sent to Space Engineers; this does not add hosted game commands or automatic NPC replies.
- Configuration's Commands & shortcuts reference lists the existing keyboard controls. Text-entry fields and modifier combinations do not trigger visibility shortcuts.
- C# scanner checks use API doubles; a full game-assembly compile and live Windows world check remain required. Installer signing and clean-PC acceptance remain release gates.

# ShipOS 0.2.0-beta.19 — armada telemetry and communications

Date: 2026-12-18. Update both ShipOS hosts and the Windows collector. Mod **2026.12.18.1** adds the hail command to in-game help; the existing fleet/chat protocol remains compatible.

- Separate Fleet telemetry page reuses the star map, instruments, visibility tools, GPS corridors and range/ETA measurements. Tagged owned/friendly loaded grids have persistent, world-scoped last-known records; docked grids retain their own IDs. Missing reports are never treated as destruction.
- Covenant's Your armada register adds callsigns, roles, task groups, colors, officers, assigned contacts and missions. Each vessel has an independent, editable multi-stop course. These private planning records share through opted-in mission sync; they do not steer ships or replace the flagship navigation LCD plan.
- Local Comms window sends reviewed text into Space Engineers and offers selected-vessel AI discussion using current telemetry and saved missions. `/shipos hail <grid-id> <message>` selects that context in game. AI replies are drafts until explicitly sent from the web window. Game replies use brief technical language.
- Chat delivery is session-bound, bounded, deduplicated and expires without offline replay. The updated collector waits for its reply slot to clear before accepting another message. Public access is unchanged; fleet records and comms are private. Hosted comms remain disabled; use the local host for game messages and Ollama.
- Assigned bed cards display their owner's portrait, with initials when no valid portrait exists.

# ShipOS 0.2.0-beta.18 Earth-diaspora contact dossiers

- Authored 84 distinct names and fictional post-apocalyptic Earth-diaspora lives for the portrait contact catalog. Profiles include titles, origins, backgrounds, service/work histories, disciplinary records, custody/prison histories, qualifications, and current aims.
- Histories include clean records, uncertain archives, dismissed allegations, actual wrongdoing, unjust detention, restitution, and rehabilitation. They are narrative context, not verified records or automatic hiring exclusions; availability, rates, and game abilities are unchanged.
- New catalog contacts use the authored defaults. Existing identities and captain edits are not silently rewritten on startup. Dossiers use the existing editable biography/qualification fields, so private sync and backups remain compatible with beta.17.
- No telemetry-mod or collector update is required. Hosted contact records remain accessible only to the echoboard administrator.

# ShipOS 0.2.0-beta.17 shared Covenant contacts and quarters

- Added explicit, world-bound, two-way synchronization for vessel registration, cruise plans, itinerary, people, bookings, quarters, finances and the remaining allowlisted mission records. Hosted Mission Control follows the actual game-world ledger after authorization; old hosted-only records remain available as a separate backup.
- Existing relay keys stay telemetry/navigation-only until the echoboard owner grants private access. Enable synchronization separately on the local host. Credentials, AI settings and browser-local preferences stay on their computers.
- Revision checks, a durable retry journal, three-way record merging and explicit conflict review protect concurrent/offline edits. Linked charter, personnel, berth and financial records are treated atomically; recovery snapshots precede replacement.
- Added Configuration status, enable/pause, grant/revoke and backup/conflict controls. Only the verified echoboard administrator can view or edit hosted Mission Control; the anonymous read-only flight view is unchanged.
- The 84 bundled portraits now become individual editable Covenant contacts, with stable per-world identities and import receipts to preserve existing profiles and prevent duplicate initialization. Crew, passengers, patients and other contacts share the same registry.
- Moved bed sections, multi-bed selection, designations and owner assignment into **Covenant → Quarters & care**. Profiles link to berth management and assigned beds link back to the same contact. Explicit passenger/patient registration does not create a fare, booking, payment or in-game character.
- No telemetry-mod or Windows collector update is required when the ShipOS host runs on the other computer. The updated Windows installer includes the new host synchronization modules. No game actions are sent by synchronization.

# ShipOS 0.2.0-beta.16 flexible cruise timing

- Plan an open-ended cruise, rough target, or flexible duration range before choosing stops or registering a ship. Use hours or days, including fractional values.
- Stopovers now support hours and days up to one year, with explicit saves and precise minutes for existing records. Timing remains editable during active bookings without altering reservations or navigation.
- The cruise outlook separates intended duration from estimated flight plus all listed stopovers, including departure/final-port stays. Extra time and overruns are advisory, never deadlines.
- Existing records remain compatible. Private plans are not added to the public flight display. No telemetry-mod update is required.

# ShipOS 0.2.0-beta.15 Covenant charter dispatch

- Private Mission Control now includes Covenant Space Flight Control: vessel registration, offered services, multi-stop itinerary, route-matched simulated requests, per-leg capacity and a voyage manifest.
- Persistent linked people profiles support authored/generated contacts, hiring terms, qualifications, biography, portraits and retained booking history. Existing crew, passengers, quarters and independent missions remain available.
- Passenger/medical bookings reserve real designated berths; medical work requires a hired doctor profile. Delivery and ledger payment are explicit captain actions, not game commands.
- Covie and a cheerful comic-book visual theme belong to the charter workspace only. Telemetry styling and public-read-only access remain unchanged.
- See [Covenant operations](COVENANT.md) for setup, data migration and capability boundaries. This source change does not require a telemetry-mod update.

# ShipOS 0.2.0-beta.14 browser alarm tones and public flight view

Date: 2026-12-17. App/helper update; telemetry mod **2026.12.17.5** is unchanged.

- Wired the existing local alarm preference to synthesized web audio: an Apollo-inspired repeating double beep for the red master warning and a softer, lower caution chime. Existing local tests preview the tones; no game command is sent.
- Added a remembered browser-local Mute/Unmute control immediately beside Preference. Mute does not acknowledge or hide the visual alarm. Reset, caution expiry, disabling sound and page cleanup stop playback. Browser autoplay restrictions and unavailable audio are surfaced in the control.
- Stale telemetry stays visible but does not sound an alarm. No mod or collector update is required for browser audio.
- Added an anonymous, read-only hosted flight view with labels, exact XYZ, current destination/ETA, artificial horizon and synthetic FLIR. A server-side allowlist strips mission/personnel records, block details, world/session identities, notes and connection details. Last-known flight snapshots remain public after the game disconnects.
- Hosted private reads, edits, downloads and configuration now require the verified WordPress login `echoboard` with administrator role. Other WordPress administrators and members have public flight access only. The local PC's existing access and pairing model is unchanged.

## Previous: 0.2.0-beta.13 named block damage alarms

Date: 2026-12-17. App/helper update; named damage reports require mod **2026.12.17.5**.

- Master-alarm damage messages now include the affected blocks' in-game names. A scrollable list beside the alarm shows every reported name and block ID, including duplicate names. Names update with telemetry even while the warning is latched; acknowledgement behavior is unchanged. Stale readings are labeled.
- Mod **2026.12.17.5** sends up to 64 non-functional terminal-block names per reported grid, with the full count retained. The existing IsFunctional trigger and per-grid scan scope are unchanged: unfinished/broken terminal blocks can count, switched-off or unpowered healthy blocks do not. This does not add armor damage detection or expand scanning to mechanical subgrids.
- Older mods still show counts with an update hint. Close Space Engineers, update the local mod, then reload the world to receive names. No new collector protocol or game command is required. Automated C# checks use API doubles; the Windows world remains the live acceptance check.

## Previous: 0.2.0-beta.12 bulk quarters and NPC deployment review

Date: 2026-12-17. App/helper update; telemetry mod **2026.12.17.4** is unchanged.

- Select multiple beds using checkboxes, select all, and move the selection to a section or Unassigned in one update. Owners, labels and designations are preserved. Stale selections, capacity limits and open bed editors are guarded.
- Added the local **Review NPC deployment** panel for saved hired profiles: parameters, assigned berth, readiness, prior creation receipt and explicit in-game approval instructions. Review fingerprints reject changed profiles/berths/sessions before a new command is queued. No live NPCs are spawned by opening the panel or organizing beds.
- Established the [NPC deployment architecture](NPC_DEPLOYMENT.md) around the existing durable AiEnabled command queue. Physical NPC tracking, follow/work orders and bed interactions are future stages. Creation receipts are not live NPC status. Hosted game-control permissions are unchanged.
- Rebuilt the unsigned Windows installer and collector downloads. Existing beta.11 collectors/mods remain compatible; update the computer hosting ShipOS for the new local deployment review. Automated tests use isolated fixtures, not the live Windows game.

## Previous: 0.2.0-beta.11 quarters and bed sections

Date: 2026-12-17. Quarters and bed management update; detection requires mod **2026.12.17.4**.

- Added **Mission control → Quarters** with detected beds, editable bed labels, sections that can be added, renamed, reordered or removed, and crew/passenger berth owners. Optional Captain, Crew, Passenger and Medical designations describe the berth separately from its owner. Removing a section preserves bed labels, designations and owners. Moving a person to a different bed requires confirmation.
- Mod **2026.12.17.4** identifies supported bed definitions on the controlled ship and its mechanical subgrids. Install the updated mod while the game is closed, reload the world and control a cockpit. Ordinary docking does not combine ship accommodation. See [Quarters](QUARTERS.md) for supported definitions and scan limits.
- Bed observations are stored separately from user assignments and scoped to the actual game world. Missing beds and missing profiles retain saved assignments for review. Telemetry polling never edits mission records. Local and hosted assignment records remain separate.
- Removed hardcoded accommodation counts from the ship profile. This is the first live ship-inventory integration; the broader Mission control redesign is not included.
- Scanner checks use API doubles. A real Space Engineers compile and live-world detection check are still required on the gaming PC. Bed assignments do not command NPCs or claim physical occupancy.

## Previous: 0.2.0-beta.10 telemetry layout cleanup

Date: 2026-12-17. UI-only update; mod **2026.12.17.3** and the existing navigation protocol are unchanged.

- Removed the routine flight-path synchronization message, planning disclaimer, redundant map headings and planet-scale summary. Connection errors and stale-route warnings remain visible; scale controls remain in Configuration.
- Moved travel corridors and distance arcs below the map. The hosted position readout now shows only XYZ coordinates, with freshness available in its tooltip and the connection indicator.
- Moved alarm controls directly below Numpad visibility, above the map, without a separate alarm drawer. The existing alarm indicator, reset and local preference remain beside the test buttons.
- Rebuilt the unsigned Windows installer with the same interface changes. Existing beta.9 gaming-PC collectors and the current mod do not need an update for this UI cleanup.

## Previous: 0.2.0-beta.9 shared navigation

Date: 2026-12-17. See [setup and limits](NAVIGATION.md).

- One projected destination and cruise speed per game world, synchronized between authorized local hosts, paired browsers and Echoboard. Destination coordinates travel with the route, independent of contact catalogs and mission-record autosave.
- Concurrent edits use revision checks. Stale/offline writes never overwrite newer routes on reconnect. The last known route remains visible with a synchronization warning.
- Mod **2026.12.17.3** and the beta.9 Windows collector display destination, current-to-target coordinates, distance and cruise ETA on `[SHIPOS]` LCDs. Existing `location` panels switch automatically; `navigation` is an explicit alias; `coordinates` stays XYZ-only. `/shipos nav` gives a non-AI navigation report.
- Game chat already reaches the configured host Ollama via `/shipos <question>` or `@ShipOS <question>`; navigation facts now join its context. Browser may be closed; helper/collector and Ollama must remain running.
- Existing relay keys now have limited navigation-plan read/write scope for their broadcast world, not mission records, AI chat, steering, crew or credit actions. Updated security/privacy documentation describes the scope. NPC work is unchanged.
- Includes the beta.8 command reference below. Installer remains unsigned; actual in-game LCD rendering requires verification in Space Engineers after installing and reloading the world.

## Previous: 0.2.0-beta.8 command reference

Date: 2026-12-17. Local development build; publication is a separate release step.

- Added a closed-by-default **Commands & shortcuts** drawer inside Configuration on Telemetry and Mission control, including the hosted UI.
- Mod **2026.12.17.2** answers `/shipos help`, `/shipos`, and `@ShipOS help` locally, before the AI queue. Help does not need a collector, enabled comms, or Ollama. Reload the world after installing the updated mod.
- The local host also answers `help` from older connected mods without calling AI, including when comms are off or the web AI terminal is busy. Existing authentication, world/session checks, and action approvals remain intact.
- One catalog drives the web reference, host fallback, and generated C# help. Builds and tests check synchronization and chat length limits. See [Commands](COMMANDS.md).

## Previous: 0.2.0-beta.7 stabilization release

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
