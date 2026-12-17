# NPC deployment architecture

## Use the first deployment workflow

On the **local ShipOS helper**, open **Mission control → Contacts & crew**, save a contact and hire them. In **Hired crew**, choose **Review NPC deployment**. The review shows the server-saved name, AiEnabled behavior, engineer model, suit color, optional assigned berth, readiness and last deployment result.

Reviewing does not create an NPC. Choose **Request NPC · approve in game**, then stand on foot on safe stationary ground/deck and type `/shipos crew approve` within two minutes. `/shipos crew cancel` declines. The existing game adapter requires AiEnabled, a supported local single-player session, and a matching authenticated collector or local game-file transport. It finds a safe position near the approving player; it does not spawn at bed coordinates.

Quarters assignments, wages, qualifications and portraits remain administrative records. The berth preview is from this helper's mission ledger, not hosted Echoboard records. Moving beds between sections never sends an NPC command. No new mod protocol is introduced; mod **2026.12.17.4** remains current. Live AiEnabled spawning must still be verified in the Windows world; automated tests do not run the game.

## Boundaries and lifecycle

1. **Profile**: saved hired contact with stable crew ID and allowlisted name/behavior/model/color. `runtime/npc-deployment.mjs` normalizes this profile and builds a read-only plan.
2. **Review**: local-admin `GET /api/admin/crew/plan?worldId=…&crewId=…`. The plan fingerprint covers world, game session, bridge identity, normalized profile and saved berth. A changed review is rejected before a new request is queued. Telemetry timestamps do not invalidate it. Existing API clients may omit the optional fingerprint; all existing authorization and validation still apply.
3. **Intent**: `POST /api/admin/crew/spawn` queues the saved profile, never client-supplied spawn parameters or arbitrary commands. Two minutes to approve; one pending game action at a time. No hosted spawning endpoint/backchannel.
4. **Transport and execution**: the durable SQLite queue delivers only to the matching bridge/world/session. The game adapter validates and records approval before executing the AiEnabled operation.
5. **Receipt**: queued → awaiting-approval → confirmed/failed/unconfirmed. A never-delivered timeout fails safely. A delivered timeout is unconfirmed and blocks another spawn of that crew member. Repeated requests return the existing nonfailed receipt. Confirmed entity IDs are strings to preserve 64-bit identity.

A creation receipt is **not evidence of current life, location, health or employment**. Neither death nor a missing telemetry observation should automatically cause a respawn. Failed requests can be reviewed and retried; uncertain results require checking in game. Credits share the existing approval queue and are unchanged.

## Next architecture stages (not implemented)

- Observe a live NPC roster scoped by world and entity ID, with observation age and unknown/missing states separate from creation receipts.
- Reconcile crew profiles with observed entities without automatic resurrection or deleting historical receipts. Explicit recovery/replacement decisions need their own audited workflow.
- Add allowlisted follow, stay, work and dismissal intents only after verifying the installed AiEnabled API and game permissions. Each needs validation, delivery/retry semantics, receipts and cancellation.
- Treat bed interaction/pathfinding as a separate capability. A reserved berth or a Medical designation is not proof that an NPC can reach, sleep in, or receive treatment from that bed.

Do not use the AI's prose as an executable game command. Future AI suggestions must pass through the same explicit, bounded approval architecture.
