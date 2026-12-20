# Quarters and bed assignments

Open **Mission control → Covenant → Quarters & care**. The top-level quarters shortcut opens this same Covenant workspace. It connects observed Space Engineers beds to the contact registry's crew, passenger and patient records. It does not create game blocks, teleport people, change game ownership, or instruct an NPC to sleep.

## First scan

Install mod **2026.12.17.4** with the game closed, then reload the world. The local ShipOS host needs the matching Quarters update. The existing split-PC collector transports the added telemetry without a new command protocol.

Take control of the ship through a cockpit/control seat. The mod scans its mechanically connected grids every ten seconds, including rotor, hinge and piston sections but excluding separately connector- or landing-gear-docked vessels/stations. A merge-block connection is one grid and cannot be separated this way. On foot, no current ship is inferred: the host retains the last scan and its original timestamp.

Recognized definitions are CryoChamber subtypes `LargeBlockBed`, `LargeBlockBedFree`, `LargeBlockHalfBed`, `LargeBlockHalfBedOffset`, `LargeBlockInsetBed`, and `SmallBlockBunkBed`. Ordinary cryopods and non-bed blocks renamed "Bed" do not count. Unknown modded variants require an explicit mapping; a zero count is not a guarantee that every modded bed variant is supported.

Scans are capped at 512 beds, 128 mechanically attached grids, and 100,000 block-definition inspections. API failures and caps mark the scan incomplete. Missing beds are not inferred from an incomplete scan. Coordinates and integrity are observations at the scan time, not continuously updated readings.

## Organize accommodation

- Select a scanned ship. Add sections such as "Deck 2 — Crew" or "Passenger cabins"; rename, reorder, or remove them.
- Check **Select bed** on several cards (or **Select all beds**), choose **Move selected beds to**, then **Move selected beds**. Choose **Unassigned** to clear their section. This is one saved update, preserving each label, designation and owner; missing saved beds can be organized too. Finish or cancel individual bed edits before selecting beds. Selection clears when changing ships/worlds. If a selected bed moves or a section disappears, review the selection before retrying.
- A bed can have a ShipOS label, a section, a designation (**Captain**, **Crew**, **Passenger**, or **Medical**), and one assigned crew member or passenger. Leaving a bed unassigned or not designated is valid.
- Check **Available for passengers** directly on a bed card to offer it for Covenant fares. This also sets its designation to Passenger. Uncheck it to close the bed to new fares without cancelling existing bookings. An occupied bed's checkbox is disabled: explicitly clear its owner through **Edit bed → Owner → No owner → Save bed** first. The checkbox never removes an owner. Legacy Passenger beds with no owner remain open until explicitly unchecked. Labels and section names alone do not offer a bed.
- A passenger fare still requires a functional bed on the registered flagship and a confirmed scan less than 60 seconds old. Take control of that ship and allow its ten-second scan cycle to refresh. An active booking holds its berth across its pickup-to-destination route legs; unchecking availability preserves that reservation.
- For patient work, choose **Edit bed → Bed designation → Medical** and leave the bed unowned. A section named "Medical" alone is not enough. Medical bed cards have no ordinary passenger checkbox: their capacity counts automatically when functional, freshly scanned and not reserved by overlapping bookings. To repurpose one for ordinary passengers, explicitly change its designation in **Edit bed**. Patient-transfer and medevac jobs also require a hired doctor-qualified contact; medical support is a separate role.
- Designation describes the berth's purpose, not the person's employment. A crew member or passenger can occupy a Medical berth; Captain is a berth designation, not a separate personnel record type. Medical does not imply treatment, occupancy detection, or a different physical block. Unknown modded medical furniture still requires an explicit supported definition.
- Removing a section moves its beds to Unassigned and retains their labels and owners. No physical bed is deleted.
- Only hired crew and passengers who are not Delivered/Declined can receive a new assignment. Moving a person from another bed requires confirmation. One person has at most one assigned bed per game world.
- Assignments refer to stable person and bed identities, not names. A renamed block/person retains its assignment. Removed beds or deleted/ineligible people leave visible records for review rather than silently freeing the berth.
- A full bed entity keeps its ID when its grid changes. An unfinished block uses a grid/cell fallback; its identity can change when construction creates an entity. Review that old assignment manually. Mechanical group splits/merges can change ship identity; relocated beds retain their owners but need a section on the new ship.

"Functional" is game block health, not proof a person can walk to or use the bed. Assigned owner is an administrative berth reservation, not physical occupancy. Kitchens, supplies, room pressure, NPC sleep behavior and multi-occupant furniture capacity are not inferred in this first pass.

## Automatic berths and Crew overflow

Accepting a Covenant booking automatically reserves individual beds for its route legs: Medical for patients, Passenger for ordinary travelers, then empty Crew bunks for either kind of overflow. Crew overflow is a single shared pool, never counted twice. Captain’s quarters and existing owners are protected; a hired doctor is still required for patient-transfer and medevac work. Crew bed cards have an **Available for overflow** checkbox, enabled by default on unowned Crew beds unless previously closed. Turning it off preserves existing reservations.

For travelers registered through **Add as passenger** or **Record as patient**, select their ship and click **Auto-assign passengers & patients**. Patients receive first choice of overflow. This creates ordinary saved owner assignments only for eligible, currently unberthed travelers; it skips active bookings, existing linked crew/passenger owners, delivered/declined records, and ordinary hired crew. It preserves section, label and designation. Any travelers without suitable capacity remain unassigned, with a count reported. This is an explicit action, not an automatic rewrite when telemetry refreshes. Manually assigned owners must still be cleared explicitly when appropriate.

Booking reservations appear on their bed cards with the traveler’s portrait, name, patient/passenger role, route and pickup/aboard status. They are not permanent owners: completion or cancellation releases the reservation. Different non-overlapping trips may share the same bed, and all active reservations are shown. Assigning a permanent owner to a booking-reserved bed is blocked until the booking is finished or cancelled. No NPC movement or physical occupancy is implied.

## Storage and access

Bed observations are stored separately from editable mission records. Polling cannot overwrite sections or assignments, and old scans cannot replace newer ones. All stored records include the game-world identity. Existing save revision checks protect simultaneous edits.

An explicitly reconciled replacement vessel can carry a world-scoped `retiredShips` record linking its old ship ID to the replacement. This hides only the old raw scan from Quarters; it does not rewrite telemetry, infer matches from names, or erase annotations. Any saved sections or assignments not moved during that reconciliation remain visible for review. Passenger availability and retirement metadata require the matching Quarters update on both hosts when private mission sync is enabled.

Browsers connected to the same ShipOS host share its assignments. The telemetry channel carries detected beds, not personnel files or berth assignments. With the separate [private mission synchronization](MISSION_SYNC.md) capability and local opt-in, the same world's sections and assignments are copied both ways together with linked crew/passenger and charter records. Without that opt-in, local and hosted ledgers remain separate. Only the verified `echoboard` administrator can view or edit hosted quarters; public flight visitors cannot see them. Synchronization adds no game-control channel.

Automated C# scanner tests use API doubles. Actual game compilation and confirmation of the detected beds on the Windows machine remain acceptance checks after installing the mod.
