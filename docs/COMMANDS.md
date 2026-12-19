# ShipOS command reference

Open **Configuration → Commands & shortcuts** on either app page. The drawer starts closed and lists game chat commands, LCD/grid tags, prerequisites, and web keyboard shortcuts. In Space Engineers, **`/shipos help`** lists chat commands without an AI-generated answer.

Mod **2026.12.17.4** handles help locally, including bare `/shipos` and `@ShipOS help`, without a collector or Ollama. Install the updated mod with the world closed, then reload it. Older connected mods can send `help` to the beta.8 host as a compatibility fallback. That fallback still validates the authenticated bridge and current game world/session. The web AI terminal is conversational; it does not execute the game's slash commands.

## Fleet tags and names

With the updated mod, put `[ShipOS]` in either the grid's Info-tab name or a radio/laser antenna block's name on that same physical grid. HUD display text alone does not enroll a grid. Ownership/friendly checks still apply, and each subgrid needs its own qualifying tag.

A meaningful tagged grid name wins. Generic `Subgrid` names use a same-grid antenna label: radio HUD display text when available, otherwise the block name; laser antennas use the block name. Tagged antennas take priority. An already-tagged grid can use an untagged antenna's label. Covenant callsigns remain separate from the game's names.

## Existing keyboard controls

- **Numpad 9 / 8 / 7 / 6 / 5:** asteroids / neutral contacts / hostile contacts / GPS points / non-player labels. These do not run while typing in form fields.
- **Arrow keys:** pan the focused map. **+ or = / - or _:** zoom in/out. Map keyboard controls are unavailable in Forward view.
- **~ or backtick:** toggle the local AI terminal, except while typing or using an open contact/personnel modal.
- **Esc:** close the terminal, Comms window, or contact/personnel modal.
- **Enter / Shift+Enter** in the AI terminal: send / newline. Comms uses an explicit Send button.

## Detached AI and game-chat windows

Open the AI terminal with **~**, or open **Comms**, then choose **Pop out**. This opens a real browser window that can move to another monitor while the main ShipOS map stays visible. Allow pop-ups for the local ShipOS address if the browser blocks it. **Dock in ShipOS**, closing the child window, or **Esc** in the child returns it to the main app without losing its draft, conversation, or pending send identity. Keep the main ShipOS tab open; reloading or closing that tab ends its windows and in-memory conversations.

For storytelling, ask the terminal AI for dialogue, then use **Use in game composer** on a reply (local administrator only). Comms loads it as an **unsent draft**; if you already have text, choose Replace or Append. Review the address and edit to the 600-character game-chat limit before pressing **Send to SE chat**. Long replies are preserved for editing, never silently truncated or automatically sent. **Ask onboard AI** and game delivery remain separate actions. Comms still requires the existing local administrator session and an active game bridge; a detached window grants no extra access.

## Adding a command

Navigation commands (`/shipos nav`, LCD `navigation` / `location`, and XYZ-only `coordinates`) are documented in [shared navigation](NAVIGATION.md). Direct AI questions use `/shipos <question>` and include the current navigation context; this does not execute flight controls.

1. Implement the actual handler and its permissions/validation first. A catalog entry only documents a command; it cannot grant game authority or make an unimplemented command work.
2. Add the command to **`runtime/command-reference.json`**. Include its syntax, aliases, description, and prerequisites. Chat entries also need a concise `help` description.
3. Run **`pnpm commands`** to regenerate `ShipOSCommands.cs`. Do not edit the generated file directly. The web drawer reads the same catalog; the host fallback uses `runtime/command-reference.mjs`.
4. Run **`pnpm test`** and **`pnpm build`**. Tests reject stale generated help, overlong game-chat lines, or a legacy reply exceeding 800 characters. If the list outgrows that budget, add explicit help topics/paging before expanding it further.
5. Bump the mod version when game code or generated help changes, and the app version for a release. Rebuild the installer before publishing. The mod ZIP and installer must contain `ShipOSCommands.cs`; installed hosts must contain both command-reference runtime files.

Keep historical release notes intact. Never list a planned command as available until its handler exists and has tests.
