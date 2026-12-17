# Private mission synchronization

Mission synchronization connects the local ShipOS host to `shipos.echoboardhq.com` for one explicitly selected Space Engineers world. It is separate from telemetry and the existing display-only navigation channel. It runs while the ShipOS host is running; the browser and game do not need to stay open after that world has broadcast.

## Setup

1. Enable the existing telemetry relay on the local host and broadcast the intended game world at least once.
2. On Echoboard, sign in as the exact `echoboard` WordPress administrator. In **Configuration → Gaming PC telemetry relay**, find the matching key and observed world. Choose **Review private mission access**, then confirm its world-bound **Private mission read + write** grant.
3. On the local host, open **Configuration → Private mission synchronization**, enable it for the current world, and confirm. The status reports connection, last success and any conflict. A hosted grant alone does not mean records are current.
4. Reload a previously open hosted page after its first grant: the active mission ledger changes from the old hosted-only workspace to the actual game-world workspace. Existing browser drafts are not silently moved between worlds.

The first connection seeds an empty copy from the populated copy. If both copies already contain different records with no shared history, synchronization pauses for a deliberate choice. The previous `hosted-world` ledger is retained separately and can be downloaded from hosted Configuration; it is not silently blended into the new game-world ledger.

## What is copied

The explicit allowlist in `runtime/mission-sync.mjs` includes the registered vessel, services, availability, cruise plan, itinerary, people, offers, bookings, manifests, crew/passenger files, bed sections and assignments, finances, cargo, jobs, logs, notes, portraits, contacts, directories, medical/security/stores records, ship configurations, corridors, measurements and shared contact-label/color overrides. Shared-field deletions propagate too.

Credentials, pairing grants, relay keys, server settings, Ollama host/model selection, browser-local preferences and cached telemetry remain on their own computers. The live position and current projected destination continue through their existing telemetry/navigation channels. The mission channel never sends AI prompts, spawns NPCs, applies game credits, steers a ship or executes mirrored records as commands. Previously recorded game-credit receipts inside the mission ledger remain historical records; they cannot replay the transaction.

## Concurrent edits and recovery

- Connected hosts check about every 2.5 seconds; browsers refresh saved records on their normal polling cycle. This is eventual synchronization, not a real-time shared text editor.
- Offline edits remain saved locally. Reconnection uses the last common snapshot and revision checks, not timestamps or blind last-writer-wins replacement.
- Independent top-level records can merge. Vessel/charter data, crew, passengers, quarters and finances are treated as one linked group to preserve reservations and settlement invariants. Competing edits to that group require review even if they affect different fields.
- On conflict, download both copies, review them, and explicitly choose **local** or **hosted**. This replaces the other copy's synchronized records as a whole, not just the field you were editing. Confirmation includes both revisions; changed copies require a fresh review. Existing snapshots are preserved.
- Backups are captured before imported changes, hosted relay writes and explicit conflict resolution. The old hosted-only ledger stays available independently. Lost network replies and process restarts retain a durable synchronization journal rather than blindly retrying a write.

## Access and scope

Only the verified `echoboard` administrator can view or edit hosted Mission Control. Anonymous visitors and other WordPress accounts still see only the filtered read-only flight view. Local trusted-LAN pairing retains its existing editor permissions; local synchronization settings are loopback-admin only.

Existing relay keys start without mission access. A separate grant extends that key's authority to read and replace allowlisted mission records for its fixed game world. Protect it like a private credential. Changing worlds never automatically transfers that authority: revoke the prior private grant and authorize the new observed world deliberately.

**Pause private sync** stops this local host without deleting either copy or revoking the remote grant. **Revoke private access** on Echoboard removes that key's mission authority while leaving telemetry/navigation available. Revoking the entire key stops all of its relay access. None of these actions erases previously synchronized records or backups.
