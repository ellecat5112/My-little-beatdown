# My Little Beatdown

A modular, data-driven 2D fighting game engine with a 32x32 pixel-art look.
It runs a deterministic 60 Hz simulation that is ready for rollback, ships as
an installable desktop app built with Electron, and has an add-on system for
community content.

This branch is **Milestone 1**, the engine core:

| Area | What is in Milestone 1 |
| --- | --- |
| Desktop app | Electron shell, `app://` / `mlb-addon://` protocols, persistent user-data paths, portable mode, installers via electron-builder |
| Settings & Device Optimization | Ultra / Balanced / Laptop / Potato presets, auto-detect, render scale, window modes, low-DPI canvas, particles, afterimages, flash, shake, parallax, VSync / FPS cap, background FPS, Perf HUD, audio mix, rebinding, deadzone, input delay 0–4 |
| Simulation | Fixed-point integer sim at 384x216, seeded PRNG stored in world state, data-compiled characters/stages, hit/hurt/push/throw/armor boxes, projectiles, Awakening, stage hazards/props/transitions |
| Netcode core | Serializable world snapshots, GGPO-style ring-buffer rollback, simulated link with latency/jitter/loss, desync detection by checksum, deterministic replays |
| Online lobby (logic) | 8-player room model: Active Ring / Waiting Line / Spectators, rotation rules |
| Modes | `GameModeController`: Versus, Training, Arcade ladders, branching Story, CPU vs CPU, Net-test |
| Economy & calendar | Currency, locked roster/palettes, sandbox mode, holiday clock with gifts, achievements |
| Add-ons | `AddonLoader` with semver checks, dependency order and a hook registry (`sim.*`, `hud.draw`, `economy.*`, `match.*`) |
| Character Select | Category tabs, matchup multipliers (Competitive/Neutral), locked cards with quick-unlock, animated previews, stat radar, Awakening preview, palettes, Strong/Weak-vs, lock-in animation |
| Presentation | Rollback-safe VFX/SFX (event dedupe), WebAudio synth SFX and chiptune music, F1 debug overlay, F3 Perf HUD |

## Quick start

```bash
npm install
npm run dev            # browser build at http://localhost:5173 (saves go to localStorage)
npm run dev:desktop    # Electron window + Vite hot reload
npm start              # full build, then run Electron
```

Build and package:

```bash
npm run build          # typecheck + web bundle (dist/) + electron main (dist-electron/)
npm run dist:win       # NSIS installer  -> release/
npm run dist:mac       # DMG             -> release/
npm run dist:linux     # AppImage + deb  -> release/
```

Quality gates:

```bash
npm run typecheck
npm test               # vitest: determinism, rollback, replays, economy, add-ons, modes
npm run validate:data  # compile all data + add-ons, check references, run a determinism smoke sim
npm run validate:data -- path/to/my/addons   # check your own add-on folder
```

## Where data lives

Bundled assets are read-only. Everything the player creates goes to a
separate user-data directory:

| OS | User-data directory |
| --- | --- |
| Windows | `%APPDATA%\My Little Beatdown` |
| macOS | `~/Library/Application Support/My Little Beatdown` |
| Linux | `~/.config/My Little Beatdown` |
| Portable | `<exe folder>/UserData` when a `portable.flag` file sits next to the executable |
| Override | `MLB_DATA_DIR=/some/path` |

```
<userData>/
  settings.json        device/graphics/audio/controls settings (never affects the sim)
  saves/profile.json   currency, unlocks, achievements, arcade/story progress, claimed gifts
  replays/*.json       automatically saved match replays (input logs + checksum)
  addons/<pack>/       drop add-on folders here (sample pack copied on first run)
  logs/
```

In the browser build the same files are kept in `localStorage`, and the add-ons
come from the bundled `addons-sample/` folder.

## Controls

| Action | Player 1 | Player 2 |
| --- | --- | --- |
| Move | W A S D | Arrow keys |
| Light / Medium / Heavy | J / K / L | Numpad 1/2/3 (or , . /) |
| Special | U | Numpad 4 (or ;) |
| Interact (stage props) | I | Numpad 5 (or ') |
| Awaken | O | Numpad 6 (or ]) |
| Start / Pause | Enter | Numpad Enter |

Gamepads use the standard mapping. All bindings, the deadzone and input delay
can be changed under **Settings → Controls**.

Menus: arrows/WASD to move, Enter/J to confirm, Esc/K to go back, Q/E to switch tabs.
On Character Select, Tab toggles Competitive/Neutral matchups.

Hotkeys:

| Key | Action |
| --- | --- |
| F1 | Debug overlay: hit/hurt/push/throw/armor/projectile boxes, frame data, input history, checksums, rollback stats |
| F2 / Shift+F2 | Training: reset positions / save state |
| F4 / Shift+F4 | Training: refill HP and meter / load state |
| F5 / F6 | Dummy block mode / dummy stance |
| F7 / Shift+F7 | +1000 / −1000 currency (debug) |
| F8 / Shift+F8 | Cycle forced holiday / back to real clock |
| F9 | Add-on inspector |
| F10 / Shift+F10 | Open add-ons / saves folder |
| F12 | Toggle the input-history lane in a match |
| F3 | Perf HUD |
| F11 | Fullscreen |

## Directory structure

```
electron/                Desktop shell (main process, preload bridge, path resolution)
  main.ts                window, app:// + mlb-addon:// protocols, IPC, display modes
  paths.ts               user-data / portable / MLB_DATA_DIR resolution, first-run setup
  preload.ts             exposes window.mlbHost (contextIsolation on)
shared/host-api.ts       Contract between renderer and host (paths, file IO, add-on listing)
electron-builder.yml     Installer config (NSIS / DMG / AppImage / deb)

public/assets/           Bundled, read-only core content
  manifest.json          entry point listing every content file
  characters/            fighters (+ _templates/ for inheritance)
  stages/                stages: parallax layers, hazards, props, transitions
  data/                  presets, matchups, economy, holidays, achievements, arcade, story
public/addons-sample/    Sample add-on (Winter Frost Pack) copied into <userData>/addons

src/engine/              Engine (no DOM in sim/ or core/)
  core/                  fixed point, PRNG, input word, checksum
  sim/                   deterministic simulation (world, fighter, combat, commands, stage)
  data/                  JSON schemas, loaders/compilers, ContentRegistry, matchup charts
  net/                   rollback session, simulated transport, replays, lobby model
  modes/                 GameModeController, match drivers, match factory
  ai/                    CPU controller (seeded, deterministic)
  economy/               profile store, economy manager, holiday calendar
  addons/                AddonLoader, HookRegistry, semver
  settings/              SettingsManager, device auto-detect
  input/                 keyboard/gamepad manager with rebinding capture
  render/                screen scaler, sprites/CLUT palettes, stage + match renderers, VFX, event filter
  audio/                 WebAudio synth SFX and chiptune music
  debug/                 F1 overlay, frame data, input history, perf HUD
  platform/host.ts       Electron bridge or browser fallback
src/game/                Application layer
  app.ts                 scene stack, services, toasts, global hotkeys
  loop.ts                fixed-timestep loop (60 Hz sim, decoupled render)
  flow.ts                runs GameModeController steps as scenes
  scenes/                main menu, settings, character/stage select, match, story, info screens
  ui/                    widgets and per-player menu input
scripts/validate-data.ts Content + add-on validator
tests/                   vitest suites
docs/                    ARCHITECTURE, ADDONS, DATA_LAYOUT
```

More detail:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the sim/render split, rollback, determinism rules and the frame lifecycle.
- [docs/DATA_LAYOUT.md](docs/DATA_LAYOUT.md): JSON schemas for characters, stages, matchups, economy, holidays and modes.
- [docs/ADDONS.md](docs/ADDONS.md): how to write an add-on, the hook reference and determinism rules.

## Known limitations (Milestone 1)

- Online play has no real transport yet. The lobby model and rollback session are built and tested over a simulated link (Main Menu → Rollback Test), but WebRTC and signaling are still to come.
- The art is procedural. Characters use generated 32x32 sprites that are recoloured through CLUT palettes, and the sprite-sheet import path is defined in the schema but no hand-drawn sheets ship yet.
- Gamepad slot assignment is chosen per session and is not saved.
- The story modifier `hazardIntensity` is parsed but not yet applied.
- Changing VSync applies after a restart in the desktop app. The FPS cap applies immediately.

## Roadmap

- **M2 (online):** WebRTC data-channel transport, a signaling service, an online Rooms UI built on the lobby model, spectator input streams, and rollback network stats in the lobby.
- **M3 (content):** a sprite-sheet pipeline and editor tooling, more fighters and stages, announcer voice and sample packs.
- **M4 (polish):** tag/FFA rules for 4-player rings, a replay browser with seek, and accessibility options.
