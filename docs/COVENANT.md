# Covenant Space Flight Control

Covenant is the commander's private armada-management and charter-operations desk. Its cheerful comic-book dispatch UI and Covie mascot are scoped to this workspace; the telemetry instruments remain unchanged. Covenant is a locally managed simulation, not a public marketplace of real players.

## Your armada

Put `[ShipOS]` in each loaded owned/friendly grid’s Info-tab name, or in a radio/laser antenna’s block name on that grid. For example, name a radio antenna `[ShipOS] Fleet antenna` and set its HUD text to `CSFC Wayfarer`. A generic `Subgrid` then appears as `[ShipOS] CSFC Wayfarer`. Laser dishes have no HUD-text field in the game API: name the dish `[ShipOS] CSFC Wayfarer` instead. An intentionally named tagged grid still takes priority. Install the updated mod and reload the world; new antenna discovery can take ten simulation seconds. Open **Fleet telemetry** for the technical fleet overview, or **Covenant → Your armada** for assignments. Select a row to inspect the vessel. Set its callsign, role (including drone, satellite, carrier or station), task group, color, officer in charge, contact assignments and mission. Save the vessel assignment explicitly. These records do not alter game ownership or move characters.

The fleet cache remembers up to 512 grid IDs per world. The mod currently reports the nearest 128 eligible loaded grids; unloading, removing the tag, changing ownership or losing the connection leaves a clearly marked last-known record. Docking does not merge grid IDs. Splits or merges that create new game IDs are new assets, not automatic identity migrations. Grid system readings cover that grid only, not all docked grids. Unknown readings stay unknown.

Each vessel can save up to 24 waypoints with a chosen cruise speed. Use known contacts or enter coordinates, reorder/remove stops, then save the vessel course. Routes originate at that vessel's last reported position. Positions are snapshots, not moving-target pursuit. ETA excludes acceleration, braking, hazards and docking. Per-vessel courses never replace the existing flagship navigation/LCD plan and do not invoke autopilot. Use the map's existing corridor and two-object measurement tools for travel lanes and distance/ETA arcs. Relative-motion tools require both reported velocity vectors.

Contact assignments can include crew, passengers and patients. They are administrative associations, not physical occupancy. Use **Quarters & care** to select the appropriate ship and assign actual detected beds. The existing charter itinerary and contract-capacity workflow still belongs to the registered flagship; a satellite's mission note does not create passenger capacity or a contract.

Armada assignments and courses are part of the private, revisioned mission-sync document. Both hosts must run this update before syncing them. A concurrent edit preserves your draft and requires reviewing the saved vessel before replacement. The public flight view does not expose this register.

## Local communications

Open **Comms** in the local ShipOS header, or **Signal vessel / AI** on a reporting vessel. **Ask onboard AI** uses this computer's configured Ollama, the selected grid's telemetry and its saved Covenant mission. It produces a draft, not an NPC reply or an executed order. **Use reply in composer** lets you review that draft; **Send to SE chat** explicitly transmits the composer text. Direct sends do not need Ollama. Enable in-game comms in Configuration and keep the Windows collector connected.

Messages are printed as ShipOS in your single-player chat, with `TO <vessel>` for a selected recipient. They are not multiplayer antenna traffic and cannot execute slash commands. In game, `/shipos hail se-123 mission status` selects a vessel by grid ID; ordinary `/shipos <question>` continues to work. Replies use short technical language. Game text is limited to 600 input characters; AI replies to 280. The local window's link log contains ShipOS requests/replies and console sends, not all ordinary game chat.

Queued messages expire after two minutes and are discarded on world/session changes. `Forwarded` means the reply was handed to the transport; `collector-accepted` is not proof it appeared on screen. Update the Windows collector for reply-slot backpressure when the game is paused. The existing mod understands the delivery envelope; updating its generated help adds the hail command to `/shipos help`. Hosted visitors and relay keys cannot send chat or access Ollama.

## First voyage

You can start with **Dispatch → Plan cruise duration** before registering a vessel or choosing stops. Keep the cruise open-ended, set a rough target (for example, 7 days), or choose a flexible range (such as 4–10 days). Nothing here imposes an arrival deadline.

1. Open **Mission Control → Covenant dispatch → Vessel**. Register the ship using its detected grid ID, captain, home port, declared cargo capacity and offered services. Turn on availability when ready to take work.
2. In **Covenant → Quarters & care**, organize sections and designate real detected beds as Captain, Crew, Passenger or Medical. Captain’s quarters and existing owners are protected. Empty Crew bunks provide shared passenger/patient overflow after designated beds, unless their **Available for overflow** checkbox is unchecked. A Medical designation does not provide treatment in the game.
3. In **Itinerary**, add departure, intermediate stops and destination from map contacts, current telemetry position, or exact manual coordinates. Arrange them in travel order. Planet positions are chart references, not verified landing or docking sites.
4. Refresh the dispatch board explicitly. It creates route-matched simulated requests and a persistent hiring pool. No work is accepted automatically, and refreshing does not erase accepted bookings or contact history.
5. Review **People** to hire a doctor, pilot or engineer, or author/edit your own contacts. Hiring has a separate confirmation. One-voyage rates and ongoing monthly rates are records, not automatic payroll deductions.
6. Accept compatible work. Each individual traveler automatically reserves a suitable bed across every occupied itinerary leg; their name, portrait, route and status appear on its card. Cargo capacity is declared by the captain, not measured cargo inventory. Patient-transfer and medevac jobs require a hired doctor-qualified profile and prefer Medical beds, with spare Crew bunks for overflow. Medical beds count automatically; do not use the ordinary passenger checkbox for sickbay. In **People & hiring**, look for the **Doctor-qualified** badge: the specialty or a recorded qualification must be Doctor, Medical doctor, or Physician. Medical support titles alone do not satisfy the doctor requirement. Medical-team transport uses Passenger beds or Crew overflow and has no doctor requirement.
7. Use **Manifest** to confirm boarding/loading, delivery, cancellation and then recorded payout. Arrival does not automatically finish work. Payout is to the ShipOS ledger only, never to Space Engineers credits.
8. Project an itinerary stop when ready to fly it. This uses the existing shared navigation destination and LCD ETA channel. It does not engage autopilot.

## Profiles and historical records

Existing crew and passenger records are linked by their immutable IDs, never merged by matching names. A Covenant person can accumulate passenger, client and crew relationships without getting a new identity on every trip. Old crew/passenger operational files remain available for detailed administration and NPC deployment. Canonical profile edits preserve their links and history.

Generated profiles are explicitly marked as such. Portraits, qualifications, biographies and hiring rates are administrative information; they do not create a character or grant AI piloting/healing abilities. AiEnabled deployment still requires the separate local helper review and in-game approval. Covenant sends no spawn, movement, cargo or money commands.

The 84 bundled portraits are represented by individual, editable NPC contacts in **People & hiring**. New contacts receive distinct Earth-diaspora names, titles, backgrounds, service/work records, disciplinary and custody histories, qualifications, and current aims. These are fictional character dossiers, not verified credentials or hiring scores. A past conviction does not automatically make someone unavailable. Titles describe a character's history or civilian position, not an appointment aboard your ship. Use **Edit profile → Biography & captain's notes** to develop their story further.

Local worlds populate the catalog once; existing people and edits are preserved rather than silently replaced when defaults change. Portrait asset labels remain stable for identification. Portraits already used by saved people do not manufacture extra identities, and a per-world import receipt prevents duplicates after reload, synchronization or portrait edits. A newly granted empty hosted world waits for its first local sync; a hosted-only captain can use **Add portrait contacts** explicitly.

Use **Review hiring** to make a contact crew, **Add as passenger** for a passenger record, or **Record as patient** for a patient-care record. These actions retain the same contact identity and history. A doctor is not automatically a patient; a crew member needing care remains crew. Manual passenger/patient records do not create a charter booking, charge a fare, move anyone aboard or spawn a character.

**Manage berth** opens Covenant's **Quarters & care** for that contact. Add/remove/rename sections, select several beds to move them together, and edit individual bed labels, designations and owners. A contact needs a hired crew or eligible passenger record before receiving a berth. Selecting a contact does not itself assign a bed, and opening a saved berth's person returns to their Covenant profile. Existing bed ownership and movement confirmations are retained.

**Auto-assign passengers & patients** allocates currently unberthed, registered travelers outside bookings to the selected ship’s freshly scanned functional beds. Medical and Passenger designations are preferred, with patients first in the shared Crew overflow pool. Existing owners, active booking reservations, and Captain’s quarters are never displaced. Booking berths remain route-scoped rather than permanent owners, so delivery/cancellation releases them. See [Quarters](QUARTERS.md).

Contacts and completed/cancelled contracts are retained. Open offers can be replaced by an explicit board refresh. Bookings lock stop locations and order until they have been completed or cancelled; cruise and stopover durations remain editable. Static quarters owners are not overwritten by future voyage reservations; the manifest shows those reservations separately.

## Flexible cruise timing

- Cruise plans are independent of stops and vessel registration. Choose **Open-ended**, **Rough target**, or **Flexible range**, in hours or days; fractions such as 1.5 days are supported. Use **Save cruise plan** to apply the change.
- Each stop has an explicit **Save stopover** control and hours/days units, with minutes available for precise old values. Zero means no planned stay. New stops start at two hours; existing stop times are preserved. Individual durations support up to 365 days.
- The timing outlook separates cruise intent from the route estimate. Its total includes constant-speed flight between stops plus **every** listed stopover, including departure and final port. Without two stops and a positive cruise speed, the flight estimate remains unknown.
- Spare time is available for exploring, detours, or longer stays. Exceeding a target/range is advisory only; it does not reject bookings, penalize the captain, or move the ship.
- Timing edits do not cancel offers, change reserved beds, or publish navigation. The in-game LCD keeps the existing current-leg ETA. These plans are not game-clock countdowns or scheduled automatic actions.
- Changes from another view are detected before saving a timing draft. Reload the saved plan or stopover to resolve a conflict; your draft is not silently substituted for newer records.

## Data and permissions

`shipos-covenant` is stored in the existing revisioned world-state document and included in backups. Both local and hosted servers validate its shape and semantic relationships. Stale-revision protection is unchanged. Linked crew/passenger changes save in the same revisioned state request. Merely opening Covenant does not migrate or rewrite existing records; the first explicit edit persists the linked registry.

Live bed scans must be from the registered ship and current world and less than 60 seconds old to sell berths. Missing, damaged, undesignated or statically reserved beds cannot silently become capacity. Existing reservations remain visible when telemetry disappears; the captain must review changed ship conditions before departure.

The public flight feed contains no Covenant profiles, bookings, rates, medical needs or manifests. Hosted owner access remains restricted to the verified `echoboard` administrator account. With **Private mission synchronization** enabled for the same game world on both hosts, vessel registration, cruise timing, itinerary, profiles, bookings, quarters, finances and other mission records synchronize in both directions. Device credentials, AI configuration and browser-local display preferences are not copied. See [mission synchronization](MISSION_SYNC.md) for setup and conflict recovery.

## Current boundaries

- One registered charter flagship and charter itinerary per world ledger; the armada register holds independent vessel assignments and waypoint courses.
- Fifteen pickup/transit/delivery templates across passenger, medical, freight, charter, assistance and specialist services. Specialized titles do not imply extra game mechanics.
- ETA uses the existing constant cruise-speed estimate, plus declared stop dwell time where shown; no acceleration, braking, obstacles, docking or combat model.
- No actual multi-user accounts, passenger movement, automatic payroll, deadline penalties, reputation economy, or automatic mission completion.
- Keep these explicit boundaries when extending the workflow. Future game actions must use the established bounded approval system, not execute AI prose.
