# ShipOS command reference

Open **Configuration → Commands & shortcuts** on either app page. The drawer starts closed and lists game chat commands, LCD/grid tags, prerequisites, and web keyboard shortcuts. In Space Engineers, **`/shipos help`** lists chat commands without an AI-generated answer.

Mod **2026.12.17.3** handles help locally, including bare `/shipos` and `@ShipOS help`, without a collector or Ollama. Install the updated mod with the world closed, then reload it. Older connected mods can send `help` to the beta.8 host as a compatibility fallback. That fallback still validates the authenticated bridge and current game world/session. The web AI terminal is conversational; it does not execute the game's slash commands.

## Adding a command

Navigation commands (`/shipos nav`, LCD `navigation` / `location`, and XYZ-only `coordinates`) are documented in [shared navigation](NAVIGATION.md). Direct AI questions use `/shipos <question>` and include the current navigation context; this does not execute flight controls.

1. Implement the actual handler and its permissions/validation first. A catalog entry only documents a command; it cannot grant game authority or make an unimplemented command work.
2. Add the command to **`runtime/command-reference.json`**. Include its syntax, aliases, description, and prerequisites. Chat entries also need a concise `help` description.
3. Run **`pnpm commands`** to regenerate `ShipOSCommands.cs`. Do not edit the generated file directly. The web drawer reads the same catalog; the host fallback uses `runtime/command-reference.mjs`.
4. Run **`pnpm test`** and **`pnpm build`**. Tests reject stale generated help, overlong game-chat lines, or a legacy reply exceeding 800 characters. If the list outgrows that budget, add explicit help topics/paging before expanding it further.
5. Bump the mod version when game code or generated help changes, and the app version for a release. Rebuild the installer before publishing. The mod ZIP and installer must contain `ShipOSCommands.cs`; installed hosts must contain both command-reference runtime files.

Keep historical release notes intact. Never list a planned command as available until its handler exists and has tests.
