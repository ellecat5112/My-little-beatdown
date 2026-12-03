# Architecture

My Little Beatdown is built in three layers with one hard rule between them:
**nothing outside `src/engine/sim` and `src/engine/core` can change the
outcome of a match.**

```
┌──────────────────────────────────────────────────────────────────────┐
│ electron/            desktop shell: paths, protocols, IPC, windows    │
│ shared/host-api.ts   the only contract between shell and renderer     │
├──────────────────────────────────────────────────────────────────────┤
│ src/game/            application: scenes, menus, flow, loop, app      │
├──────────────────────────────────────────────────────────────────────┤
│ src/engine/          engine services                                  │
│   render/ audio/ debug/ input/ settings/   presentation + devices     │
│   modes/ ai/ net/ economy/ addons/ data/   orchestration + content    │
│   sim/ core/                               DETERMINISTIC CORE         │
└──────────────────────────────────────────────────────────────────────┘
```

## Deterministic core (`sim/`, `core/`)

- **Integers only.** Positions and velocities are fixed point (`FP_SHIFT = 8`,
  so 1 px = 256 units). Multipliers are permille integers (`1080` = ×1.08).
  `core/fixed.ts` provides `toFP`, `mulPermille` and `idiv`, which truncates
  toward zero the same way on every platform.
- **Seeded PRNG in the world.** `core/prng.ts` is mulberry32. Its state is a
  field of `WorldState`, so it is snapshotted and rolled back with everything
  else. The sim never calls `Math.random`, `Date` or `performance`.
- **Pure step.** `step(ctx, world, inputs)` advances exactly one 1/60 s frame.
  `MatchContext` holds the read-only compiled data: characters, stage, config
  and hooks. `WorldState` holds everything that changes, as plain arrays and
  numbers, so `snapshot()` is a structured clone and `worldChecksum()` is an
  FNV-1a hash over it. The per-frame `events` list is excluded from the hash.
- **Input word.** Each player sends one 16-bit integer per frame: 4 direction
  bits plus buttons (L, M, H, S, Interact, Awaken, Start). `core/input.ts`
  cleans SOCD and converts directions to numpad notation relative to facing.
  `sim/commands.ts` reads a per-fighter motion buffer for 236/623/[4]6/66/L+M
  style commands.
- **Data compiled once.** `data/characterLoader.ts` and `data/stageLoader.ts`
  turn human-friendly JSON (pixels, decimals, names) into integer tables
  indexed by number. That way the sim never parses or looks up strings.

What the sim covers: walking/dashing/jumping/air dashes/flight, hit/hurt/push/
throw/armor boxes, guard types, chip, hitstun/blockstun/hitstop, juggles,
knockdowns, wall/ground bounces, throws and techs, projectiles with
durability, resources, Awakening, matchup multipliers (Competitive mode),
stage hazards, interactable props and stage transitions.

### Determinism rules (for engine code and `sim.*` add-on hooks)

1. Use integer math only, with `Math.trunc` or `idiv` for division. No floats
   should reach the world state.
2. No wall clock, no `Math.random`, no iterating over objects whose key order
   depends on insertion from outside the sim.
3. All mutable state lives in `WorldState`. Module-level variables are
   forbidden in `sim/`.
4. Every simulated frame emits the same presentation events (`emit(...)`).
   The renderer decides whether to show them.

`tests/simulation.test.ts` and `npm run validate:data` run every character
twice from the same seed and compare checksums.

## Rollback (`net/rollback.ts`)

A `RollbackSession` wraps the sim, GGPO style:

- Local inputs are scheduled `inputDelay` frames ahead (0–4, from settings).
  Every packet re-sends all unacknowledged inputs, so packet loss heals itself.
- Missing remote inputs are **predicted** by repeating the last known input.
- A ring buffer holds snapshots for the last `MAX_ROLLBACK = 10` frames.
- When a late remote input differs from the prediction, the session restores
  the snapshot at that frame and re-simulates to the present in one tick.
- If the local side gets too far ahead of the confirmed frame, it **stalls**
  for a frame instead of exceeding the window.
- **Time sync:** every input packet carries the sender's frame and how far
  ahead of the remote it thinks it is. The session averages
  `(localAhead − remoteAhead) / 2` over 40 samples, re-evaluated every 60
  frames. If the average is 1.5 frames or more, the faster side spends up to 8
  wait frames, one every 4 frames, so the slowdown isn't visible.
- Every 30th confirmed frame the peers exchange checksums. Checkpoints that
  are crossed in one jump are checked from the snapshot ring. A mismatch
  records `desyncFrame`.
- `pump()` services the link without advancing: poll, send, apply pending
  rollbacks. Online drivers use it while waiting for `matchGo`, while holding
  on a predicted final frame, and for 3 s after the match ends.
- Stats: ping, rollbacks (count, max, average), stalls, sync waits, frame
  advantage and time since the last packet.

`net/transport.ts` defines a `Transport` interface and a `SimulatedLink` with
configurable delay, jitter and loss. `modes/matchDriver.ts → NetTestDriver`
runs two complete peers in one process (Main Menu → Rollback Test, developer mode), so
rollback can be measured with no network at all.

Milestone 2 adds real transports in `net/rtcLink.ts`:

- `RtcLink`, an unordered WebRTC DataChannel with no retransmits
- `RelayTransport`, through the lobby server
- `HybridTransport`, which receives on both and sends over WebRTC once it is
  open

`modes/onlineDrivers.ts` has two drivers:

- `OnlineDriver` runs one rollback peer and only finishes on a *confirmed*
  final frame.
- `SpectatorDriver` replays the server's confirmed input stream behind a
  delay buffer, catching up faster when it falls behind.

The lobby server (`server/`) and the client-side `OnlineService` are
described in [NETWORKING.md](NETWORKING.md).

`net/lobby.ts` is the transport-agnostic 8-player room model with host
authority. It has three areas: the Active Ring (2–4 fighters), the Waiting
Line and the Spectator Stands. Rotation rules are `winnerStays`,
`loserStays`, `fullRotation` and `random`. Only Active Ring members exchange
rollback inputs. Spectators receive the confirmed stream. The lobby server
runs one `BattleRoom` per room, and online rings are currently fixed at 2
fighters.

### Replays (`net/replay.ts`)

A replay stores the match setup, the add-on sim fingerprint, the modifiers, a
run-length-encoded input log and the final `worldHex` checksum.
Matches are saved automatically to `<userData>/replays/`, including matches
watched as a spectator (partial ones too).

`ReplayDriver` is a seekable player. A background indexer simulates the log a
few hundred frames per tick ahead of playback. It keeps a world snapshot every
240 frames, collects timeline markers (round starts, K.O.s / time-outs,
Awakenings) and marks the replay verified when the last frame lands on the
same checksum. Seeking restores the nearest snapshot and re-simulates silently
up to the target, so any jump costs at most 240 frames of simulation. Pause,
1/4x–4x speed and frame stepping sit on top. In the viewer: Enter pauses,
Left/Right jump 5 s, Up/Down change speed, Q/E jump between rounds, U steps
one frame, and clicking the timeline seeks.

## Accessibility

Everything under **Settings → Access** is presentation or local input only,
so it works online and in replays without the other players having the same
setting:

- **Color Mode** (`render/hudTheme.ts`): red-green or blue-yellow safe HUD
  palettes for health, recoverable health, teams and warnings. In 3–4 fighter
  matches the team number is also printed next to each name.
- **High-Contrast HUD**: white bar outlines and solid panels behind text.
- **Reduce Flashing** turns off hit flashes and white screen flashes.
  **Reduce Motion** turns off screen shake, afterimages, animated parallax and
  scrolling menu backgrounds.
- **Announcer Captions** (normal or large) show the announcer's calls as text,
  even with the voice turned off.
- **Simple Inputs** (`input/simpleInputs.ts`), per local player: Special +
  direction performs special moves. The assist expands the press into the
  real motion over 3 frames *before* the simulation, like a macro, so the sim,
  replays and rollback are unchanged.
- **Input Display** shows the input history in every match.

## Rollback-safe presentation

The renderer and audio **never read inputs and never mutate the world**.
They draw whatever world state the driver holds after the tick.

- `render/eventFilter.ts` deduplicates sim events by
  `(frame, kind, id, entity, param)`. When rollback re-simulates frames, the
  same hit spark or SFX is emitted again and gets filtered out. Events that
  appear only after a correction are played only if they are still recent
  (≤ 6 frames old). Without this, sounds would echo and sparks would double.
- `render/vfx.ts` keeps particles, sparks, shake and flash outside the world
  state. Their amounts scale with the settings (particle density,
  flash/shake %, afterimages). Particle randomness uses a separate PRNG that
  is not part of the sim.
- `audio/audioManager.ts` synthesises SFX with WebAudio (sample overrides can
  be registered). It throttles the same sound to once per 30 ms and pans by
  screen x. Music is a small chiptune sequencer that crossfades between
  tracks.

## Frame lifecycle (`game/loop.ts`)

```
requestAnimationFrame / timer
  └─ accumulator += dt  (capped; at most 5 catch-up ticks)
       while accumulator >= 16.67 ms:
         input.poll()            → per-player input words (+ menu actions)
         scene.update()          → MatchScene: driver.tick(localInputs)
                                     ├─ LocalDriver / NetTestDriver / ReplayDriver
                                     ├─ step() or RollbackSession.advance()
                                     └─ events → EventFilter → vfx / audio / stats
  └─ render (skipped when the FPS cap says so)
       scene.draw(ctx at 384x216) → debug overlay → perf HUD → screen.present()
```

The sim always runs at 60 Hz. Settings change only how often the frame is
drawn (FPS cap, VSync, background FPS, pause when unfocused) and how it is
scaled (`render/screen.ts`: integer nearest-neighbour scaling, render scale
and the low-DPI canvas). Toggling any graphics option mid-match cannot
desync anything.

## Orchestration

- `modes/matchFactory.ts` builds a `MatchContext` from registry ids,
  resolving palettes, matchup multipliers and add-on sim hooks.
- `modes/matchDriver.ts` exports these:
  - `LocalDriver`, for local players, CPU and the training dummy, with save
    and load state.
  - `NetTestDriver`, which runs two rollback peers.
  - `ReplayDriver`.
  - `OnlineDriver` and `SpectatorDriver` (in `modes/onlineDrivers.ts`).
  - `PlayerSource`, which is `local{device}`, `cpu{difficulty}` or `dummy`.
- `modes/gameModeController.ts` turns Versus, Training, Arcade and Story into
  a list of `FlowStep`s (dialogue → match → results → done). It also pays out
  rewards through the economy and tracks arcade and story progress.
  `game/flow.ts` renders those steps as scenes, so the mode logic is fully
  unit-testable without a canvas.
- `ai/cpu.ts` drives a CPU by producing input words, the same way a player
  does. It uses its own seeded PRNG, so CPU matches and their replays are
  reproducible.

## Content, economy and add-ons

- `data/registry.ts`: `ContentRegistry` holds every compiled character, stage,
  matchup group, achievement, holiday, ladder and chapter, and records where
  each came from (core or add-on id). `validateReferences()` reports broken
  links.
- `economy/`: `ProfileStore` handles the save file with debounced writes.
  `EconomyManager` covers currency, unlocks, rewards with hooks,
  achievements, the first win of the day and gifts. `calendar.ts` resolves
  fixed, moving and per-year holiday windows from a clock that can be
  overridden (Settings → Data → forced date, or F8; developer mode only).
- `addons/`: `AddonLoader` validates manifests, checks semver and
  dependencies, loads content and imports hook scripts. `HookRegistry`
  registers named hooks per owner and installs the `sim.*` hooks into the
  `MatchContext` hook table. Its `simFingerprint()` lists the add-ons that
  touch the sim, so replays and netplay can refuse mismatched setups. See
  [ADDONS.md](ADDONS.md).

## Desktop shell (`electron/`)

- `main.ts` serves the built renderer from `app://bundle/…`, so no `file://`
  quirks, and user add-ons from `mlb-addon://local/<folder>/…`. Both are read
  only and path-checked.
- IPC is narrow: read/write JSON under user data (with relative paths that
  are checked so they cannot escape it), list files, list add-ons, open a
  folder, set the display mode, and quit.
- `preload.ts` exposes these as `window.mlbHost`, with `contextIsolation` on
  and `nodeIntegration` off.
- `paths.ts` resolves the user-data root with this priority: `MLB_DATA_DIR`,
  then portable mode, then the OS app-data folder. It also creates the
  subfolders and copies the sample add-on on first run.
- In the browser, `platform/host.ts` provides the same API on top of
  `localStorage`.
- *Host LAN Server* (`mlb:lan:start|stop|status` IPC) runs the
  `server/wsServer.ts` lobby inside the main process on `0.0.0.0`. It stops
  when the app quits.
- While an online match exists, `game/loop.ts` sets `keepAlive`. It then
  ignores the background-FPS pause and wakes at least 30 times a second, so a
  backgrounded window doesn't starve the opponent.
