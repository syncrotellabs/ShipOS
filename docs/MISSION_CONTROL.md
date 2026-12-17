# Mission control · beta.11

## Quarters and bed assignments

Open **Mission control → Quarters** to group detected beds into sections, add or rename sections, change their order, and remove sections without deleting bed labels or owners. Designate berths as Captain, Crew, Passenger or Medical independently of their owners. Assign hired crew or current passengers to individual berths. A person can own one bed per world; moving an existing owner asks for confirmation.

Detection requires mod **2026.12.17.5** and a controlled ship cockpit. Assignments are ShipOS records, not physical occupancy or NPC orders. Last-known scans and missing-bed annotations are retained. Local and hosted mission records remain separate. See [Quarters setup and limits](QUARTERS.md).

## What can I do next—and why?

Mission control suggests next steps from fresh telemetry, known destinations, open missions, recorded supply shortages, and available contacts. Every card explains its evidence and benefit. It does not invent ore deposits, contracts, services, or safe routes. Plan a suggestion as a mission, add a purpose and completion criteria, then set a known navigation target. Unknown GPS destinations must be recorded before routing. Mission payouts and wages are ledger records, not automatic in-game transactions.

## Hire a contact and deploy an AiEnabled helper

1. Open **Mission control → Contacts & crew → New contact**. Set name, job, portrait, wage, qualifications, and NPC parameters.
2. **Hire contact** adds them to your roster. It does not yet create an NPC or deduct game credits.
3. On the local ShipOS host, choose **Review NPC deployment**. Check the saved name, behavior, model, suit color and optional berth, then select **Request NPC · approve in game**. The game must report AiEnabled readiness. This requires the updated helper, gaming-PC collector (if separate), and local mod **2026.12.17.5**. See [deployment architecture and limits](NPC_DEPLOYMENT.md).
4. Stand on foot in a safe clear area on stationary ground or a stationary deck. Type `/shipos crew approve` within two minutes, or `/shipos crew cancel` to decline. A game callback confirms the actual NPC creation.
5. Use AiEnabled's interaction menu to issue orders. `CREW` companions also receive an initial follow request; repair/combat/scavenger helpers use their respective roles.

The adapter uses the author's [AiEnabled API](https://github.com/jturp/AiEnabled/blob/main/API/RemoteBotAPI.cs). It passes the name, engineer model, suit color, and helper behavior (`CREW`, `REPAIR`, `COMBAT`, `SCAVENGER`). Portraits and qualifications remain profile data; they do not produce custom game models or abilities. The adapter still needs a live AiEnabled v1.9 world test; this development machine has no Space Engineers reference assemblies or running world.

An `unconfirmed` result means inspect the game, not retry. Durable receipts block duplicate spawning after uncertain execution. There is intentionally no automatic respawn after a helper dies or after a game reload.

## Travel corridors and distance arcs

Open **Telemetry → Travel corridors & distance arcs**. Name a corridor, add two or more GPS points in travel order (dropdown or map crosshairs), then save. Saved corridors retain coordinate snapshots per world even if a game GPS marker disappears. Toggle visibility, recolor, or delete them without changing the original GPS points.

Choose objects A and B from the dropdowns or with **Pick A/B on map** to draw an annotated arc. Set the full speed to your actual world limit, including speed mods. The initial value is 100 m/s. Distance is straight-line, center-to-center, based on last reported positions—not the drawn arc's length. ETA excludes acceleration, braking, gravity, jumps, obstacles, and target motion. Corridor ETA sums every leg. Neither feature is collision-aware autopilot.

## Sandbox credits

Open **Configuration → Sandbox cheats**, select a preset or enter a whole amount from 1 to 1,000,000,000.

- **Add to both balances** requests actual Space Engineers credits. Type `/shipos credits approve` in game within two minutes, or `/shipos credits cancel`. ShipOS adds one auditable ledger entry only after the game reports the exact bank increase. The totals of the two accounts are not synchronized.
- **ShipOS ledger only** adds a clearly labeled sandbox entry without touching the game.

Save the world after game-side changes. An unconfirmed credit result blocks further game credit requests; inspect the game balance before any manual intervention. ShipOS will not guess whether a request succeeded or automatically add the amount again.

## Updating and boundaries

From this clone: `pnpm install`, `pnpm build`, then `pnpm start`. Update the collector on the gaming PC and reinstall the bundled mod while the game is closed, then reload the world. Existing bridge keys remain valid; no new key is needed just to upgrade. Installer packaging includes the new module, but no new signed/public installer is implied by this source change.

Only the local host administrator can request game actions; paired screens and the hosted website cannot. Requests are bounded, short-lived, tied to the active world/session/collector, and separately approved by the local game player. The hosted relay has no command backchannel. Receipts are stored in the local helper database and the mod's world storage. Existing mission/personnel records and the `?page=story` URL remain compatible.
