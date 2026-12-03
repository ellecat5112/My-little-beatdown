# Data layout and schemas

All content is JSON. The TypeScript definitions in
`src/engine/data/schema.ts` are the source of truth. This page explains them,
with examples taken from `public/assets/`.

Units in files are chosen for designers: pixels, pixels/frame, frames, and
multipliers written as decimals (`1.08`). Loaders convert all of it to fixed
point and permille integers once, at load time.

Box convention: `[x, y, w, h]` relative to the fighter's feet while facing
right, with y pointing down. A standing hurtbox is therefore
`[-7, -28, 14, 28]`.

## Entry point: `assets/manifest.json`

```json
{
  "schema": "mlb.manifest/1",
  "engineVersion": "0.1.0",
  "templates": ["characters/_templates/base_humanoid.json"],
  "characters": ["characters/ember.json", "characters/zephyr.json", "..."],
  "stages": ["stages/ember_foundry.json", "stages/training_grid.json"],
  "data": {
    "settingsPresets": "data/settings_presets.json",
    "matchups": "data/matchup_chart.json",
    "achievements": "data/achievements.json",
    "holidays": "data/holidays.json",
    "economy": "data/economy.json",
    "arcadeLadders": "data/arcade_ladders.json",
    "storyCampaign": "data/story_campaign.json"
  }
}
```

## Characters (`mlb.character/1`)

| Field | Meaning |
| --- | --- |
| `id`, `name`, `title`, `description` | identity and Character Select text |
| `extends` | template id (`base_humanoid`) to inherit animations, states, commands and default boxes from; the character's own entries win |
| `groups` | matchup groups. The first one is the primary group and decides the Character Select tab |
| `lockedByDefault`, `unlockCost` | economy lock |
| `radar` | 1–5 bars for power/speed/range/defense/technique (display only) |
| `stats` | `maxHp`, `weight` (100 = average), walk/back-walk/dash/backdash speeds and frames, jump velocity, gravity, `airJumps`, `airDashes`, `wallJump`, `wallCling`, optional `flight`, `pushWidth`, `attack` / `defense` multipliers |
| `resources` | meters/stacks/fuel/gauges: `max`, `start`, regen/decay, `gainOnHit`/`OnBlock`/`OnHurt`, segments |
| `sprite` | `procedural` build (bulk, head, hair, accessory, height) or `sheet` (indexed image + cell rects) |
| `palettes` | CLUT palettes; index 0 transparent. Procedural sprites use 8 entries: transparent, outline, skin, primary, primary shade, secondary, eyes/accent, highlight. Palettes can be locked and given an `unlockCost` |
| `animations` | `{ name: { loop?, frames: [...] } }` (see below) |
| `states` | move definitions (see below) |
| `commands` | input → state routes |
| `projectiles` | `anim, speed, life, durability, gravity?, spawnOffset, hitbox, hit, trail?` |
| `awakening` | the comeback/install mechanic (see below) |
| `cpu` | optional hints: `pokes`, `antiAir`, `combos`, `zoning` state names |

### Animation frame

```json
{ "sprite": "rise", "ticks": 5, "velocity": [1.0, 6.8],
  "hit": [[0, -34, 14, 28]], "hurt": [[-6, -28, 12, 24]],
  "hitGroup": 0, "vfx": "flame_burst", "sfx": "whoosh", "spawn": "fireball",
  "armor": false, "guardPoint": false, "invuln": false, "throw": [[...]] }
```

- `ticks`: how many frames the cell is shown.
- `velocity`: set on entering the frame (x is forward).
- `hitGroup`: lets a multi-hit move connect once per group.
- `spawn`: names a projectile.
- When `hurt` or `push` is left out, the default boxes for the posture are
  used.

### State (move)

```json
"ember_rising": { "kind": "special", "posture": "stand", "anim": "a_rising",
  "invuln": [0, 7], "physics": "keep", "next": "fall", "landing": "land",
  "hits": [ { "damage": 90, "hitstun": 30, "blockstun": 20, "launch": [1.5, 5], "knockdown": "soft" } ],
  "cancels": ["super"], "cost": { "resource": "meter", "amount": 0 } }
```

- `kind`: one of `normal`, `command`, `special`, `super`, `awakening`,
  `throw`, `stance` or `parry`. It sets the cancel hierarchy.
- `cancels`: on hit or block, the move can be cancelled into the listed
  levels (`normal`, `command`, `special`, `super`, `awakening`) or into named
  states. `chain` lists explicit target combos.
- `whiffCancel` and `jumpCancel` are flags.
- `invuln`: an inclusive range of frames.
- `armorHits`, `superFreeze` and `afterimage` are self-explanatory.
- `requiresAwakening`: the move only works while awakened.
- `throw`: `{ techWindow, damage, launch?, holdFrames?, direction? }`.

### Hit

`damage, chip?, minDamage?, hitstun, blockstun, hitstop?, guard (high|low|mid|overhead|unblockable), pushback?, launch?, airLaunch?, knockdown (soft|hard|false), groundBounce?, wallBounce?, otg?, juggleCost?, meterGain?, spark (light|medium|heavy|special|super), sfx?, shake?, airUnblockable?`

### Command

```json
{ "name": "Kindle Shot", "input": "236L", "state": "ember_shot", "priority": 10 }
```

Input notation uses numpad directions relative to facing (6 = forward), with
these additions:

- `[4]6M`: charge back, then forward.
- `66`: double tap.
- `j.L`: in the air.
- `L+M`: two buttons together.
- `S`: special button.
- `A`: awaken button.
- `I`: interact button.

When several commands match, the higher priority wins.

### Awakening

```json
"awakening": { "name": "Inferno Install", "mode": "install",
  "trigger": { "type": "meter", "resource": "meter", "cost": 100 },
  "durationFrames": 600, "palette": "inferno", "damageMultiplier": 1.15,
  "statOverrides": { "walkSpeed": 1.8 }, "stateOverrides": { "ember_shot": "ember_shot_aw" },
  "superFreeze": 40, "invulnFrames": 30, "auraColor": "#ffb020" }
```

- Triggers: `meter`, `lowHp` (`thresholdPercent`) or `stacks`.
- `durationFrames: 0` makes it last the rest of the round.
- `stateOverrides` swaps moves while awakened.
- `palette` must name one of the character's own palettes. The validator
  checks this.

## Stages (`mlb.stage/1`)

```json
{ "schema": "mlb.stage/1", "id": "ember_foundry", "name": "...", "initialLayout": "floor",
  "startDistance": 100, "layouts": [ {
    "id": "floor", "width": 768, "groundY": 196, "music": "match",
    "layers": [ { "id": "sky", "parallax": 0, "kind": "gradient", "colors": ["#..."] },
                { "id": "ground", "parallax": 1000, "kind": "floor", "colors": ["..."], "y": 196, "height": 20 } ],
    "hazards": [ { "id": "vent", "type": "timed", "x": 200, "period": 300, "telegraph": 60, "active": 20,
                   "box": [-10, -40, 20, 40], "hit": { "damage": 60, "hitstun": 20, "blockstun": 10 } } ],
    "interactables": [ { "id": "crate", "x": 560, "box": [...], "zone": [...], "hp": 1, "action": "throw" } ],
    "transitions": [ { "id": "wall_break", "side": "right", "toLayout": "basement", "minSpeed": 4, "damage": 120, "sequenceFrames": 90 } ] } ] }
```

- **Layer kinds**: `gradient`, `mountains`, `skyline`, `pillars`, `floor`,
  `particles`, `stars`, `clouds` or `image`. Other layer fields:
  - `parallax`: 0 means fixed to the screen, 1000 means it moves with the
    floor.
  - `scroll` and `animated`: turned off by the static-parallax setting.
  - `foreground`: draws the layer in front of the fighters.
- **Hazards**: `timed` (period/offset) or `proximity` (radius/cooldown). They
  telegraph first, then stay active for a while.
- **Interactables** have three actions:
  - `throw`: throw the prop.
  - `vault`: leap over it.
  - `launch`: stage bounce.
- **Transitions**: when a launch into the wall is faster than `minSpeed`, the
  stage switches to another layout and the hit deals bonus damage.

## Matchup chart (`mlb.matchups/1`)

```json
{ "groups": [ { "id": "fire", "name": "Fire", "color": "#ff5a36" } ],
  "bonuses": { "standard": { "damage": 1.08, "meterGain": 1.1, "chipTaken": 0.9 } },
  "relationships": [ { "attacker": "water", "defender": "fire", "bonus": "standard", "note": "Water douses Fire" } ] }
```

Multipliers apply only when **Competitive** is off, which is the Neutral
setting. Toggle it with Tab on Character Select or in Settings → Gameplay.
Character Select shows the resulting multipliers and the Strong/Weak-vs lists.

## Settings presets (`mlb.settings-presets/1`)

Each preset (`ultra`, `balanced`, `laptop`, `potato`) is a partial
`graphics` block: `renderScale`, `lowDpiCanvas`, `particleDensity`,
`afterimages`, `hitFlash`, `screenShake`, `parallax`, `vsync`, `fpsCap`,
`backgroundFps`. `autoDetect` holds the frame-time thresholds that the
auto-detect benchmark compares against.

User settings live in `<userData>/settings.json`. That file holds:

- the chosen graphics values
- audio mix
- keyboard and gamepad bindings for each player
- deadzone
- input delay
- gameplay defaults
- the data/sandbox options

**None of these values reach the simulation** except input delay, which only
changes when local inputs are scheduled. Rounds, timer and Competitive are
copied into the match config when a match starts.

## Economy, holidays, achievements

- `economy.json`: `currencyName`, `currencySymbol`, `startingBalance`, and
  reward amounts for:
  - match complete and match win
  - perfect round
  - combo hits beyond 10
  - finishing with Awakening
  - first win of the day
  - arcade clear
  - story chapter
- `holidays.json`: each holiday's window is one of these:
  - a fixed `start`/`end` (`"MM-DD"`, which may wrap past the end of the year)
  - a moving `rule` (`{ month, weekday, nth, days }`, for example
    Thanksgiving-style holidays)
  - per-year `dates`

  Each holiday also has a `banner`, `modifiers` (`currencyMultiplier`,
  `stageTint`, `snow`) and `gifts` (rewards with a `giftId`, which can be
  claimed once per year).
- `achievements.json`: each achievement watches a profile stat counter
  (`stat`, `goal`) and can have a `reward` and a `category`. It can also be
  `hidden`.
- Rewards: `{ type: currency|character|palette|stage|achievement|item, amount?, id?, character? }`.

**Sandbox mode** (Settings → Data) unlocks everything and turns off spending
without changing the saved balance.

## Arcade and story

```json
{ "ladders": [ { "id": "classic", "name": "Classic Ladder", "stages": [
    { "opponent": "zephyr", "stage": "training_grid", "difficulty": 3, "rivalCallout": "Catch me if you can!" },
    { "opponent": "boulder", "stage": "ember_foundry", "difficulty": 7, "modifiers": { "opponentAwakened": true } } ],
  "clearReward": { "type": "currency", "amount": 400 } } ] }
```

```json
{ "chapters": [ { "id": "ch2a", "title": "...", "requires": ["ch1"], "next": [],
    "beatsBefore": [ { "speaker": "Ember", "text": "...", "portrait": "ember" } ],
    "fight": { "player": "ember", "opponent": "tidecaller", "stage": "ember_foundry", "difficulty": 5,
               "modifiers": { "startingMeter": 100, "opponentAwakened": false } },
    "beatsAfter": [ ... ], "reward": { "type": "character", "id": "tidecaller" } } ] }
```

A chapter becomes available once every chapter in its `requires` list is
complete. Branches form when two chapters require the same parent.

## User data files

| File | Contents |
| --- | --- |
| `settings.json` | `SettingsManager` data (versioned; unknown keys dropped, missing keys defaulted). The `online` group holds `playerName`, `serverUrl`, `iceServers`, `relayFallback`, `lanPort` and `netHud` (see [NETWORKING.md](NETWORKING.md#settings-settingsjson--online)) |
| `saves/profile.json` | balance, unlocked characters/palettes/stages, stats counters, achievements, claimed gifts, arcade clears, story progress, disabled add-ons |
| `replays/<stamp>_<chars>.json` | `mlb.replay/1`: setup, add-on sim fingerprint, modifiers, RLE inputs, final checksum |
