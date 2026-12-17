# Covenant Space Flight Control

Covenant is the captain's private charter-operations desk inside Mission Control. Its cheerful comic-book dispatch UI and Covie mascot are scoped to this workspace; the telemetry instruments remain unchanged. Covenant is a locally managed simulation, not a public marketplace of real players.

## First voyage

1. Open **Mission Control → Covenant dispatch → Vessel**. Register the ship using its detected grid ID, captain, home port, declared cargo capacity and offered services. Turn on availability when ready to take work.
2. In **Quarters**, designate real detected beds as Passenger or Medical. Captain/Crew beds and existing owners are protected. A Medical designation does not provide treatment in the game.
3. In **Itinerary**, add departure, intermediate stops and destination from map contacts, current telemetry position, or exact manual coordinates. Arrange them in travel order. Planet positions are chart references, not verified landing or docking sites.
4. Refresh the dispatch board explicitly. It creates route-matched simulated requests and a persistent hiring pool. No work is accepted automatically, and refreshing does not erase accepted bookings or contact history.
5. Review **People** to hire a doctor, pilot or engineer, or author/edit your own contacts. Hiring has a separate confirmation. One-voyage rates and ongoing monthly rates are records, not automatic payroll deductions.
6. Accept compatible work. Each individual passenger reserves a suitable bed across every occupied itinerary leg. Cargo capacity is declared by the captain, not measured cargo inventory. Medical jobs require Medical beds and a hired doctor profile.
7. Use **Manifest** to confirm boarding/loading, delivery, cancellation and then recorded payout. Arrival does not automatically finish work. Payout is to the ShipOS ledger only, never to Space Engineers credits.
8. Project an itinerary stop when ready to fly it. This uses the existing shared navigation destination and LCD ETA channel. It does not engage autopilot.

## Profiles and historical records

Existing crew and passenger records are linked by their immutable IDs, never merged by matching names. A Covenant person can accumulate passenger, client and crew relationships without getting a new identity on every trip. Old crew/passenger operational files remain available for detailed administration and NPC deployment. Canonical profile edits preserve their links and history.

Generated profiles are explicitly marked as such. Portraits, qualifications, biographies and hiring rates are administrative information; they do not create a character or grant AI piloting/healing abilities. AiEnabled deployment still requires the separate local helper review and in-game approval. Covenant sends no spawn, movement, cargo or money commands.

Contacts and completed/cancelled contracts are retained. Open offers can be replaced by an explicit board refresh. Bookings lock itinerary changes until they have been completed or cancelled. Static quarters owners are not overwritten by future voyage reservations; the manifest shows those reservations separately.

## Data and permissions

`shipos-covenant` is stored in the existing revisioned world-state document and included in backups. Both local and hosted servers validate its shape and semantic relationships. Stale-revision protection is unchanged. Linked crew/passenger changes save in the same revisioned state request. Merely opening Covenant does not migrate or rewrite existing records; the first explicit edit persists the linked registry.

Live bed scans must be from the registered ship and current world and less than 60 seconds old to sell berths. Missing, damaged, undesignated or statically reserved beds cannot silently become capacity. Existing reservations remain visible when telemetry disappears; the captain must review changed ship conditions before departure.

The public flight feed contains no Covenant profiles, bookings, rates, medical needs or manifests. Hosted owner access remains restricted to the verified `echoboard` account. Local and hosted mission ledgers are separate; the existing shared destination channel does not synchronize private charter records between installations.

## Current boundaries

- One registered vessel and one editable multi-stop itinerary per world ledger.
- Fifteen pickup/transit/delivery templates across passenger, medical, freight, charter, assistance and specialist services. Specialized titles do not imply extra game mechanics.
- ETA uses the existing constant cruise-speed estimate, plus declared stop dwell time where shown; no acceleration, braking, obstacles, docking or combat model.
- No actual multi-user accounts, passenger movement, automatic payroll, deadline penalties, reputation economy, or automatic mission completion.
- Keep these explicit boundaries when extending the workflow. Future game actions must use the established bounded approval system, not execute AI prose.
