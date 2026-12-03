# My Little Beatdown

A fan-made **My Little Pony** fighting game, made by and for pony fans.
Twilight, Rainbow Dash, Pinkie Pie, Applejack, Rarity, Fluttershy and Spike
(plus two original ponies) are free from the start; rivals, guest ponies and
the new generation are unlocked with **bits** earned by playing. Fight across
Ponyville, Sweet Apple Acres, Canterlot, Cloudsdale, the Everfree Forest and
Maretime Bay while a synthesized baby-dragon announcer calls the rounds.

Under the hood it is a modular, data-driven 2D fighting game engine: a
deterministic 60 Hz simulation that is ready for rollback, an installable
desktop app built with Electron, online play and an add-on system for
community content.

> **Fan work.** My Little Beatdown is an unofficial, non-commercial fan game.
> My Little Pony and its characters belong to Hasbro. Character sprites come
> from the fan-made sheet in `public/assets/sprites/`. All dialogue,
> announcer lines and the story are original writing, and the announcer is a
> procedural speech synthesizer, not recordings of any actor. Honeybolt and
> Crescent Star are original characters with placeholder names; rename them
> freely.

**Version 1.0.0** contains **Milestone 1** (the engine core), **Milestone 2** (online play), **Milestone 3** (pony content), **Milestone 3.5** (art) and **Milestone 4** (party rules and polish). See [RELEASING.md](RELEASING.md) for sharing it privately with friends (web installer, self-hosted download page and auto-updates) and [NOTICE.md](NOTICE.md) for the fan-game notice and credits.

| Area | What is in it |
| --- | --- |
| Desktop app | Electron shell, `app://` / `mlb-addon://` protocols, persistent user-data paths, portable mode, installers via electron-builder |
| Settings & Device Optimization | Ultra / Balanced / Laptop / Potato presets, auto-detect, render scale, window modes, low-DPI canvas, particles, afterimages, flash, shake, parallax, VSync / FPS cap, background FPS, Perf HUD, audio mix, rebinding, deadzone, input delay 0–4 |
| Simulation | Fixed-point integer sim at 384x216, seeded PRNG stored in world state, data-compiled characters/stages, hit/hurt/push/throw/armor boxes, projectiles, Awakening, stage hazards/props/transitions |
| Netcode core | Serializable world snapshots, GGPO-style ring-buffer rollback, simulated link with latency/jitter/loss, desync detection by checksum, deterministic replays |
| Online lobby (logic) | 8-player room model: Active Ring / Waiting Line / Spectators, rotation rules |
| **Online play (M2)** | WebRTC DataChannel transport with server relay fallback, WebSocket lobby/signaling server (standalone or *Host LAN Server* in the desktop app), room browser, join by code, passwords, chat, ready-up, rotation, delayed spectator streams with late join, GGPO-style time sync, ping/rollback stats in the lobby and an in-match net HUD, cross-checked results |
| Modes | `GameModeController`: Versus, Party Battle (FFA / Teams / Tag), Training, Arcade ladders, branching Story, CPU vs CPU, Net-test (developer mode) |
| Economy & calendar | Currency, locked roster/palettes, sandbox mode (developer mode), holiday clock with gifts, achievements |
| Add-ons | `AddonLoader` with semver checks, dependency order and a hook registry (`sim.*`, `hud.draw`, `economy.*`, `match.*`) |
| Character Select | Category tabs, matchup multipliers (Competitive/Neutral), locked cards with quick-unlock, animated previews, stat radar, Awakening preview, palettes, Strong/Weak-vs, lock-in animation |
| Presentation | Rollback-safe VFX/SFX (event dedupe), WebAudio synth SFX and chiptune music, F1 debug overlay, F3 Perf HUD |
| **Art (M3.5)** | A pose rig that splits each pony into body and legs and bakes 39 limb-posed fighting frames per pony (jabs, bucks, kicks, sweeps, hits, knockdowns, jumps, casts), unique sprites for the six variant ponies (Trixie's hat and cape, Starlight's star mark, Lightning Dust's goggles, Derpy's mail bag, Pipp's tiara, Izzy's flower, new cutie marks and emblems), and stage props drawn as sheet art. `npm run sprites -- bake` regenerates all of it |
| **Release (1.0)** | Windows web installer (downloads the game from your server, shortcuts, uninstaller), self-updates on Windows/Linux and update notices on macOS, a private download page with a secret link hosted by the lobby server, uninstall from the game, app icon, crash recovery with crash reports in `logs/`, developer-only cheats, CI and a private tag-triggered release workflow, a Docker image for the server |
| **Party & polish (M4)** | Free-for-all, 2v2 Teams and 2v2 Tag rules for 3–4 fighters (offline *Party Battle* and online rings), a full-mesh rollback session for 3–4 online fighters, mid-match reconnect with a 20 s grace period and resume from a restarted app, clean drops in bigger rings, spectator replay saving, a seekable replay viewer (timeline, round markers, pause, speed, frame step), accessibility options (colorblind HUD palettes, high-contrast HUD, reduced flashing and motion, announcer captions, simple inputs, input display) |
| **Pony content (M3)** | Sprite-sheet pipeline (atlas JSON, derived poses, colour-swap palettes, `npm run sprites` tool), 15 ponies (9 free, 6 unlocked with bits) built from one template, 7 Equestria stages with critter/apple/lightning/icicle hazards and pony props, a formant-synth announcer in a baby-dragon voice, Equestrian holidays, friendship achievements, arcade ladders and an original story campaign |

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
export MLB_UPDATE_URL=http://your.host:7380/get/<key>   # your private download link (see RELEASING.md)
npm run dist:win       # Web Setup .exe (downloads the game while installing) -> release/
npm run dist:mac       # DMG + update zip -> release/
npm run dist:linux     # AppImage + deb  -> release/
```

Without `MLB_UPDATE_URL` the same commands build offline installers that
never check for updates.

Developer mode (testing cheats: F7 bits, F8 forced dates, sandbox unlock-all,
the Rollback Test bench) is on in `npm run dev`, in source builds started with
`npm start` / `npm run dev:desktop`, with `MLB_DEV=1` on an installed build,
or with `?dev` in a browser build's URL. Release builds hide it.

Play online (details in [docs/NETWORKING.md](docs/NETWORKING.md)):

```bash
npm run server         # lobby/signaling server on 0.0.0.0:7380
npm run server -- --releases ./releases   # also host the private download page + updates
docker build -t mlb-server . && docker run -p 7380:7380 -v mlb-data:/data mlb-server   # as a container (download page on)
npm run server:dev -- --port 7380 --name "Friday Night"   # same, without building
```

Then in each game: Main Menu → ONLINE → set *Player Name* and *Server*
(for example `192.168.1.20` or `wss://your.host`) → Connect → Create Room or
Browse Rooms. In the desktop app, *Host LAN Server* starts a server in the app
itself, so nobody needs a terminal.

Quality gates:

```bash
npm run typecheck
npm test               # vitest: determinism, rollback, replays, economy, add-ons, modes, online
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

Party Battle: players 3 and 4 use gamepads (3rd and 4th pad). In Tag, press
Interact + Special together to tag in your partner.

Replay viewer: Enter pause, Left/Right ±5 s, Up/Down speed, Q/E previous/next
round, U step one frame, click the timeline to seek, Esc exit.

**Settings → Access** has the accessibility options: colorblind HUD palettes,
a high-contrast HUD, reduced flashing and motion, announcer captions, input
display, and *Simple Inputs* (Special + direction for special moves).

Hotkeys:

| Key | Action |
| --- | --- |
| F1 | Debug overlay: hit/hurt/push/throw/armor/projectile boxes, frame data, input history, checksums, rollback stats |
| F2 / Shift+F2 | Training: reset positions / save state |
| F4 / Shift+F4 | Training: refill HP and meter / load state |
| F5 / F6 | Dummy block mode / dummy stance |
| F7 / Shift+F7 | +1000 / −1000 currency (developer mode only) |
| F8 / Shift+F8 | Cycle forced holiday / back to real clock (developer mode only) |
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
shared/host-api.ts       Contract between renderer and host (paths, file IO, add-on listing, LAN server)
shared/net-protocol.ts   Client <-> server wire protocol for online play
server/                  Lobby / signaling server (lobbyServer.ts logic, wsServer.ts listener, main.ts CLI)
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
  net/                   rollback session, transports (simulated, WebRTC, relay), signaling client,
                         online service, compat fingerprint, replays, lobby model
  modes/                 GameModeController, match drivers (local, online, spectator), match factory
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
  scenes/                main menu, settings, character/stage select, match, story, info screens,
                         online menu, room browser, room lobby, text input
  ui/                    widgets and per-player menu input
scripts/validate-data.ts Content + add-on validator
tests/                   vitest suites
docs/                    ARCHITECTURE, ADDONS, DATA_LAYOUT, NETWORKING
```

More detail:

Sprite tool (contact sheets and cell finding for the sprite sheet):

```bash
npm run sprites -- grid public/assets/sprites/equestria_sheet.png        # print the 64px grid and what's in each cell
npm run sprites -- anchors public/assets/sprites/equestria_sheet.png 0 2 # suggest a pivot for a cell
npm run sprites -- preview twilight dash --out preview.png --scale 2      # every pose of the listed ponies
```

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the sim/render split, rollback, determinism rules and the frame lifecycle.
- [docs/DATA_LAYOUT.md](docs/DATA_LAYOUT.md): JSON schemas for characters, stages, matchups, economy, holidays and modes.
- [docs/ADDONS.md](docs/ADDONS.md): how to write an add-on, the hook reference and determinism rules.
- [docs/NETWORKING.md](docs/NETWORKING.md): online architecture, match flow, hosting, NAT traversal and what the server trusts.

## Known limitations

- Online Teams and Tag need exactly 4 fighters; a 3-fighter ring is always FFA. A fighter who drops out of a 3–4 ring for good leaves an idle pony behind.
- Results are reported by the fighters and cross-checked by the server (matching winning team and final checksum). The server does not re-simulate matches.
- Text size is fixed: the game draws a 384x216 pixel font. Large captions are available for the announcer.
- Browsers throttle timers in hidden tabs. The game keeps itself awake during online matches, but a fully minimised browser window can still stall. The desktop app is not affected.
- A browser build served over https needs a `wss://` server (a TLS reverse proxy in front of `npm run server`).
- The fighting frames are generated, not hand-animated: the pose rig moves each pony's legs and body from its standing frame, so heads and manes don't change between poses. A hand-drawn frame added to the sheet as `<prefix>pose.<name>` (above `generatedFrom`) or named in a character's `derive` replaces a generated one without code changes.
- The announcer is a small formant synthesizer. It sounds like a scratchy cartoon baby dragon, not like any specific voice actor, and some words are clearer than others.
- The six variant ponies are built on their base pony's body (recoloured, with their own accessories, cutie marks and emblems), not drawn from scratch.
- Gamepad slot assignment is chosen per session and is not saved.
- The story modifier `hazardIntensity` is parsed but not yet applied.
- Changing VSync applies after a restart in the desktop app. The FPS cap applies immediately.

## Roadmap

- ~~**M2 (online):** WebRTC data-channel transport, a signaling service, an online Rooms UI built on the lobby model, spectator input streams, and rollback network stats in the lobby.~~ Done.
- ~~**M3 (content):** a sprite-sheet pipeline and editor tooling, more fighters and stages, announcer voice and sample packs.~~ Done: pony roster, Equestria stages, announcer, bits economy and a pony sample add-on.
- ~~**M3.5 (art):** frames for the main attacks, unique sprites for the variant ponies, stage props in the sheet.~~ Done (generated by the pose rig and pixel-art scripts; see Known limitations).
- ~~**1.0 (release):** packaging, icon, notice, crash handling, release workflow.~~ Done.
- ~~**M4 (polish):** tag/FFA rules and a rollback mesh for 3–4 fighter rings, mid-match reconnect, spectator replay saving, a replay browser with seek, and accessibility options.~~ Done.
