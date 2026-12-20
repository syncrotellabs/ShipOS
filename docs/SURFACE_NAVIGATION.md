# Surface Navigation

Open **Surface navigation** beside Telemetry. This is a separate, read-only planetary flight aid; space/fleet maps and Covenant are unchanged. The active controlled ship is followed automatically. It does not steer the ship.

## Start surveying

1. On the gaming PC, save and exit the Space Engineers world.
2. Install the current ShipOS Windows bundle, or download and install the telemetry Mod ZIP from the signed-in ShipOS configuration/downloads area. Keep the existing ShipOS collector/helper connection settings. The mod is **2026.12.20.1** or newer.
3. Reload the world with ShipOS Local Telemetry enabled. Pilot a cockpit or remote control in planetary gravity, below 12 km terrain altitude.
4. Open Surface navigation locally or on Echoboard. Points fill in gradually within approximately 2 km of the ship. It also works on airless planets/moons with natural gravity. No terrain is invented while waiting for the new feed.

North up uses planetary +Y as north, with −Z as the polar fallback. Heading up uses the ship's heading projected onto the local tangent plane; a vertical or unavailable heading falls back to north. Map width is 2, 4 or 8 km. White marks the ship/heading, blue shows 10 seconds of velocity ground track, and the dashed amber line projects the shared course. Nearby GPS/contacts use crosshairs. Click a sample for its elevation, source and time.

This page excludes asteroids and planetary markers. Contact and course overlays are limited to the nearby planetary footprint, within 12 km above the ship's local terrain reference (derived from its AGL reading). This is a surface/atmospheric display band, not an air-density measurement for each contact; mountainous terrain can differ. Without an AGL reference, contact overlays wait for data. Out-of-view courses remain saved and available on Telemetry; space/fleet tracking and visibility settings are unchanged.

## What the map means

- Shaded terrain and nominal 100 m contours use complete adjacent samples only; extreme relief uses coarser contours. Missing data remains black/unknown, including small cube-face seams.
- The survey grid has nominal spacing no greater than 250 m on a sphere of the planet's average radius. Actual surface spacing varies with terrain. This is not detailed obstacle mapping.
- Bright sample dots are **physics-confirmed terrain points**. Dim sample dots are **planet surface-model estimates**; voxel edits, caves and overhangs may differ. Triangle interiors are always interpolation, not confirmed clearance.
- Faded terrain is cached, older than 30 seconds, or offline. Recent data is not guaranteed safe. The profile can contain both estimates and older samples, and leaves gaps where triangles are missing.
- Elevation uses the planet's average-radius reference, **not ocean level**. AGL is the cockpit's separate terrain-altitude reading. Relative-clearance colors compare sampled elevation with the ship's reference altitude: red <150 m, amber <500 m, green ≥500 m. They do not account for hull dimensions, structures or obstacles between samples.
- The forward profile covers 2 km along the horizontal ship heading. It is not a predicted flight trajectory or collision scan. Nothing here provides autopilot, landing clearance or obstacle-avoidance assurance.

## Persistence, sharing and bounds

The mod budgets at most four model queries and two physics rays per six simulation ticks, on the game thread. It does not force physics loading or survey every fleet vessel. Actual performance and the full game API must still be checked in Space Engineers after installation.

Local and hosted SQLite observation caches are keyed by world and planet, separate from authored mission records. Up to 50,000 latest samples across 64 planets are retained; pruned observations can be surveyed again. Views return at most 4,096 nearby points. Changes to a planet's geometry under the same identity are rejected to avoid mixing incompatible charts.

When telemetry relay is configured, live samples and bounded cache catch-up batches go to Echoboard. Upload cursors advance only after a successful response; reconnect/restart can replay safely. Catch-up is incremental while that planet is being broadcast, not an immediate upload of every surveyed world. This is game-to-app observation sharing, not bidirectional terrain editing.

The public Surface page exposes only the existing public flight labels/coordinates/course and a read-only terrain projection. World and planet identifiers are opaque; missions, personnel, beds, settings and storage paths are not exposed. Only the Echoboard owner can access private APIs. Downloading the installer/mod still requires owner sign-in.
