# Shared flight paths and in-game AI

## Plot from any authorized console

1. Keep the ShipOS host/helper running. For separate Windows gaming and AI computers, keep the installed Windows collector running too.
2. Enable **Configuration → Optional Echoboard telemetry relay** on each independent ShipOS host, using a key from the hosted administrator page. Each host must broadcast telemetry from the same world. Browsers paired to one host already share that host. No new public ports are needed.
3. Click a planet or other contact and choose **Project flight path**. The destination's name and coordinates, plus planned cruise speed, are stored separately from mission records. Other active consoles poll every two seconds; the collector and mod add another few seconds before the LCD updates.
4. The telemetry flight-path strip shows the destination, distance, cruise ETA and synchronization state. **Clear flight path** clears it everywhere. Mission control's Flight/Navigation planner lets you change **Draft cruise m/s → Apply cruise speed**. The default is 100 m/s; set the actual full speed for a modded world.

WordPress administrators can plot on the hosted app; members remain read-only. Local administrators and paired editors can plot locally. Unconnected installations do not magically share: they need the relay and the same game world. Existing pre-beta.9 browser routes are not silently uploaded: project the desired route once after updating.

The hosted plan is authoritative while the relay is enabled. If two consoles edit the same revision, the second is rejected and refreshes to the current route. Review it and project again. If the relay is unavailable, the last known plan remains visible with a warning; failed edits are **not queued** or replayed on reconnect. Disabling the relay returns to the separate local-only plan. Enabling it adopts the hosted plan, never automatically uploads an older local route.

## In-game navigation LCD

Use a **beta.9 or newer Windows collector** and **mod 2026.12.17.3**. If upgrading an older setup, update both using the installer with the game closed, then reload the world. Collector-only or mod-only upgrades are insufficient for the split-PC display channel. Beta.10 changes only the interface; an already-working beta.9 collector and current mod can stay running.

- Include `[SHIPOS]` anywhere in the LCD panel's name.
- Put `navigation` on the first line of its Custom Data. Existing `location` panels work too and automatically switch when a flight path is active.
- The panel shows destination, current-to-target XYZ coordinates, remaining distance and cruise ETA. Coordinates are rounded to hundredths of a meter.
- Clearing the route restores the coordinates display. Use `coordinates` instead if a panel must always show XYZ only.
- A disconnected host/collector shows **LAST KNOWN / LINK STALE** after the display envelope expires (15 seconds). Cached routes are not represented as synchronized.
- Only tagged panels on owned/friendly grids are written. Each panel calculates distance from its own grid. Different focused ships can therefore have different ETAs to the same destination.

This is a **straight-line planning and display feature, not autopilot**. ETA assumes constant planned cruise speed; it does not account for acceleration, braking, jumps, atmosphere, obstacles or moving targets. The destination is a plotted coordinate snapshot, not automatic pursuit of a moving contact. GPS corridors and two-object measurement arcs remain separate mission/map records; this release synchronizes the one active projected destination.

## Ask the AI on your ShipOS computer

Keep Ollama running on the ShipOS host (AI computer `127.0.0.1`, with an installed model selected) and enable **Configuration → In-game ShipOS comms**. In game:

```text
/shipos Where are we going, and what is our ETA?
/shipos What should I check before this flight?
@ShipOS Give me a status report.
```

The collector sends this chat to your host's configured Ollama, not a hosted AI service. The context includes telemetry, the active destination and estimated cruise time. Replies appear as **ShipOS** in chat. The browser need not stay open. Asking AI does not run block actions or change the flight path.

Use `/shipos nav` for the deterministic LCD-style navigation report without AI, and `/shipos help` for the growing command list. NPC deployment is unchanged and remains a separate, explicitly approved action.

Developer checks: `pnpm test` exercises local/hosted synchronization, permissions, conflicts, disconnects and collector/chat transport. With .NET 10 installed, `pnpm check:mod-navigation` compiles the actual display parser in C# 5 mode and checks world/session binding, expiry, malformed inputs, coordinates and ETA. This is not a full mod build against Space Engineers assemblies or a live-world rendering test.
