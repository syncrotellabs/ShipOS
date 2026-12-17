# Hosted ShipOS deployment

The hosted build is separate from the Windows/local Space Engineers companion. It displays the server's shared ShipOS records, receives opt-in telemetry over HTTPS, and synchronizes the active display-only navigation plan with authorized hosts for the same game world. An additional explicit, world-bound grant enables two-way private mission synchronization; see [setup and recovery](MISSION_SYNC.md).

## Access model

- Anonymous visitors and non-owner WordPress accounts see only the public flight display. Map labels and exact XYZ are intentionally public, alongside current destination/ETA, artificial horizon and synthetic FLIR. The last known snapshot stays visible while offline.
- Only the verified, exact WordPress login `echoboard`, still holding the `administrator` role, can access private ShipOS data and controls. Another administrator or an account with the display name `echoboard` does not qualify.
- The Node service rechecks WordPress identity and enforces access on every private read and write. Existing non-owner sessions lose access immediately. Disabled or hidden controls are not the security boundary.
- `GET /api/public/flight` is a separate allowlisted data projection, not the raw telemetry packet or mission state. It omits private notes, people, beds, balances, AI messages, world/session identities, block details and connection data. Public requests cannot select other worlds, read history or write navigation.
- ShipOS never receives or stores a WordPress password. WordPress issues a signed, single-use, 60-second assertion; ShipOS stores only its own hashed session token and the WordPress user ID, display name, and role.
- The `echoboard` owner can create and revoke relay keys. A key is displayed once, stored as a SHA-256 hash on the server, and authorizes `POST /api/relay/telemetry` plus `POST /api/relay/navigation` for the key's last broadcast world. Navigation accepts only a destination snapshot, cruise speed and expected revision; it cannot read mission records, edit stories, send AI chat or control the game. See [navigation](NAVIGATION.md).
- The owner can separately grant a relay key private mission read/write access for its observed stable game world. `POST /api/relay/state` requires that capability, matching world, dedicated protocol header and revision checks. Old keys do not acquire it automatically. Device credentials/settings are excluded, and no game-control capability is added.
- Only `echoboard` can read full telemetry, manage relay keys, access downloads or open hosted Mission Control. Explicitly granted relay credentials can replicate the allowlisted private mission records without a browser session. Local PC access and pairing are unchanged.

## Build and install

Production deployments for `shipos.echoboardhq.com` use the configured EchoDeploy framework. `pnpm build:hosted` regenerates the versioned mod ZIP, gaming-PC collector ZIP, compatibility mod ZIP, checksums, and release manifest before copying them into `dist`. The owner header links directly to the current mod; **Configuration → Gaming PC downloads** includes installation steps and the collector. Downloads require the `echoboard` owner session.

Run `pnpm installer` with the .NET SDK and curl available to build the offline Windows x64 installer on Linux or Windows. It verifies a pinned official Node binary, builds the local (not hosted) app payload, and compiles the existing WinForms setup against Microsoft's .NET Framework 4.8 references. Outputs remain in ignored `.release/<version>/`; no credential or game save is packaged. The hosted build stages only verified artifacts and rejects an installer whose input-source hash has changed. Without an installer artifact, its download button is hidden. Build the installer before EchoDeploy, and restore `pnpm build` afterward if a local app is running from `dist`.

1. Install Node.js 24 and pnpm 11 on the Linux host.
2. Clone this repository to `/opt/shipos/app`, then run `pnpm install --frozen-lockfile` and `pnpm build:hosted`.
3. Create a dedicated `shipos` service account and writable `/var/lib/shipos` directory.
4. Copy `hosted/shipos.env.example` to `/etc/shipos/shipos.env`, restrict it to root and the service account, and replace the sample secret with a cryptographically random value of at least 32 bytes.
5. Add the same secret and fixed callback to WordPress `wp-config.php`:

   ```php
   define('SHIPOS_SSO_SECRET', 'the-same-long-random-secret');
   define('SHIPOS_SSO_CALLBACK', 'https://shipos.echoboardhq.com/auth/callback');
   ```

6. Copy `wordpress/shipos-sso.php` into the WordPress site's `wp-content/mu-plugins/` directory. Create that directory if it does not exist. An MU plugin avoids a separate activation step.
7. Install `hosted/shipos.service.example` as a systemd service, adjusting the Node path if necessary. Enable and start it.
8. Replace the retired `shipos.echoboardhq.com` web-server route with `hosted/nginx-shipos.conf.example`, retain the existing TLS certificate directives, test the Nginx configuration, and reload Nginx.

## Connect a gaming PC

1. Use **Owner sign-in** at `https://shipos.echoboardhq.com` with the WordPress `echoboard` administrator account.
2. Open ShipOS Configuration, enter a recognizable gaming-PC label, and choose **Create relay key**.
3. Copy the key immediately; the website cannot reveal it later.
4. On the gaming PC, open local ShipOS Configuration, paste the key under **Optional Echoboard telemetry relay**, and choose **Enable secure relay**.
5. Confirm that the local status becomes **Connected** and that the hosted Telemetry page shows **Live broadcast** and the game world. No inbound firewall or router rule is needed.

Once connected, leave the local helper or gaming-PC collector running. The public website refreshes flight data every two seconds and immediately refreshes on window focus or network restoration. If the game pauses or closes, the website keeps the final map position and changes to **Last known**; fresh packets automatically resume the live display. The local helper retains the latest unsent packet and retries interrupted uploads without waiting for another game packet.

The relay is off by default. Uploaded telemetry packets may contain world/ship names, coordinates, systems status, nearby contacts, and saved GPS names and coordinates, but not mission records or Ollama prompts. The separate private mission channel copies allowlisted records only after both the hosted grant and local opt-in. Disable the telemetry relay locally to erase the raw local key; revoke the device on the hosted page to reject future access. Hosted telemetry retention is bounded to 1,000 packets and 32 MB. Mission records persist independently; pre-write mission backups retain the latest 30 per world.

## Verification

1. `curl https://shipos.echoboardhq.com/healthz` returns `{"ok":true}`.
2. A logged-out browser sees only the map/current course and flight instruments. `?page=story` must not open Mission Control. Only the public feed and map assets are accessible without authentication.
3. A normal WordPress member or non-owner administrator receives HTTP 403 for private APIs, including `GET /api/state`, full telemetry, quarters and navigation; anonymous requests receive HTTP 401. Public writes receive HTTP 405.
4. The verified `echoboard` owner can read/edit private records. Test mutations only in disposable fixtures, not production mission records.
5. Reusing a callback assertion fails; ending the ShipOS session returns to Echoboard HQ.
6. An administrator can create a relay key; the key appears in that creation response but never in the device list.
7. A configured gaming PC receives HTTP 202 from the relay endpoint, while the same key receives HTTP 401 after revocation.
8. Public snapshots contain only allowlisted flight data, with no hidden private fields in JSON. An unavailable WordPress service cannot prevent the public feed from loading; private access fails closed.

Keep `/etc/shipos/shipos.env`, `wp-config.php`, the SQLite database, backups, and raw relay keys outside Git. Rotate the WordPress shared secret if either host configuration is exposed; existing ShipOS sessions can be invalidated by deleting the `sessions` rows or the hosted SQLite database during a maintenance window. Revoke any relay key that may have been exposed and create a replacement.
