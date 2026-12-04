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
  "templates": ["characters/_templates/base_pony.json"],
  "atlases": ["sprites/equestria.atlas.json"],
  "characters": ["characters/twilight.json", "characters/dash.json", "..."],
  "stages": ["stages/ponyville.json", "stages/training_grid.json", "..."],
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
| `extends` | a template id (`base_pony`) or an already loaded character id. Animations, states, commands, projectiles, sprite recipes and default boxes are inherited and the character's own entries win. From a character, name, palettes and lock are not inherited, and a command replaces the parent's command with the same name *or* input (so a variant can rename moves) |
| `announce` | optional ARPAbet pronunciation of the name for the announcer, e.g. `"F R AO1 S T B AY2 T"`. Without it the name is looked up in the announcer's dictionary or guessed from its spelling |
| `groups` | matchup groups. The first one decides the Character Select tab (`mane6`, `friends`, `oc`, `rivals`, `newgen`), the second is the pony race used for type matchups (`earth`, `pegasus`, `unicorn`, `dragon`) |
| `lockedByDefault`, `unlockCost` | economy lock |
| `giftOnly` | can't be bought; only unlocked by a gift (holiday gift or achievement reward). Implies locked |
| `mimic` | in a match the character becomes a copy of its first opponent (not another mimic): their states, commands, stats, sprites and supers, under the mimic's own name, drawn with a violet shimmer. Character Select still shows its own sprite |
| `radar` | 1–5 bars for power/speed/range/defense/technique (display only) |
| `stats` | `maxHp`, `weight` (100 = average), walk/back-walk/dash/backdash speeds and frames, jump velocity, gravity, `airJumps`, `airDashes`, `wallJump`, `wallCling`, optional `flight`, `pushWidth`, `attack` / `defense` multipliers |
| `resources` | meters/stacks/fuel/gauges: `max`, `start`, regen/decay, `gainOnHit`/`OnBlock`/`OnHurt`, segments |
| `sprite` | `sheet` (cells of an atlas plus derived poses, see below) or the older `procedural` build (bulk, head, hair, accessory, height) |
| `palettes` | Sheet sprites: `{ id, name, accent?, map: { "#from": "#to" } }` exact colour swaps (an empty map is the original colours). Procedural sprites: 8-entry CLUT `colors`. Palettes can be locked and given an `unlockCost` |
| `animations` | `{ name: { loop?, frames: [...] } }` (see below) |
| `states` | move definitions (see below) |
| `commands` | input → state routes |
| `projectiles` | `anim, speed, life, durability, gravity?, spawnOffset, hitbox, hit, trail?` |
| `awakening` | the comeback/install mechanic (see below) |
| `cpu` | optional hints: `pokes`, `antiAir`, `combos`, `zoning` state names |

### Sheet sprites and atlases

An atlas (`mlb.atlas/1`) names rectangles of a PNG and where each one stands:

```json
{ "schema": "mlb.atlas/1", "id": "equestria", "image": "equestria_sheet.png", "size": [751, 488],
  "cells": {
    "twilight.stand": { "rect": [0, 128, 64, 64], "pivot": [28, 52] },
    "twilight.bolt0": { "rect": [215, 145, 14, 13], "pivot": "center" } } }
```

- `pivot` is the point between the hooves (`[x, y]` in the cell, `"bottom"`
  or `"center"`). Pixels with alpha below 16 are dropped; translucent pixels
  keep their alpha.
- Keep the pivot the same for every frame of a pony so walk cycles don't jitter.

A character's `sprite` points at an atlas:

```json
"sprite": { "type": "sheet", "atlas": "equestria", "prefix": "twilight.", "emblem": "twilight.mark",
  "cells": { "idle0": "stand", "walk0": "walk1" },
  "anchors": { "legLine": -12, "front": 6, "rear": -6, "head": [12, -36], "horn": [20, -49], "magic": "#e070ff" },
  "derive": {
    "crouch": { "from": "idle0", "ops": [ { "op": "legs", "rows": 6 } ] },
    "cast1": { "from": "idle0", "ops": [ { "op": "glow", "r": 4 } ] },
    "buck1": { "from": "idle0", "ops": [ { "op": "rotate", "deg": -20, "about": "front" } ] },
    "p_bolt0": { "from": "bolt0", "ops": [ { "op": "flipX" } ] } } }
```

A frame's `sprite` name is resolved in this order: a baked
`<prefix>pose.<name>` cell (with the `glow`, `tint` and `overlay` ops of the
matching `derive` recipe layered on top), the `derive` recipe, `cells`
alias, `<prefix><name>`, any cell of the atlas by full name, then a built-in
effect `fx.apple`, `fx.bolt`, `fx.star`, `fx.heart`, `fx.balloon`,
`fx.rainbow`, `fx.cloud`, `fx.confetti`, `fx.orb`, `fx.note`, `fx.muffin`,
`fx.leaf` or `fx.cake` (add a digit for the second phase: `fx.star1`).

Recipe ops are applied in order around the pivot (y negative is up):

| Op | Fields | Effect |
| --- | --- | --- |
| `legs` | `rows` | removes leg rows just above `legLine` so the body sinks while the hooves stay down |
| `rotate` | `deg` (positive tips the nose down), `about?` | rotates around the pivot or an anchor |
| `shear` | `k` (positive leans the top forward), `about?` | leans the pose |
| `scale` | `x?`, `y?`, `about?` | stretches |
| `flipX` / `flipY` | `about?` | mirrors |
| `shift` | `x?`, `y?` | moves the pixels against the pivot |
| `glow` | `at?` (default `horn`), `r?`, `color?` (default the `magic` anchor colour) | a soft magic glow |
| `overlay` | `cell`, `at?`, `under?`, `flipX?` | stamps another sprite (an effect cell, a derived pose) on top or underneath |
| `tint` | `color`, `amount` (0–1) | blends every pixel towards a colour |

`about` and `at` take an anchor (`pivot`, `front`, `rear`, `head`, `horn`,
`center`) or an `[x, y]` point relative to the pivot. `legLine`, `front` and
`rear` are x/y offsets, `head` and `horn` are points, and `magic` is the
colour of the pony's magic. The template `base_pony` already defines
recipes for every standard pose, so a pony only needs `prefix`, `anchors`
and its own special-move sprites. Check the result with
`npm run sprites -- preview <id> [<id>...]`.

#### Generated art (`npm run sprites -- bake`)

Everything on the Equestria sheet from the atlas' `generatedFrom` row down is
rebuilt by `npm run sprites -- bake` (never edit it by hand; it is idempotent):

- **Pose frames** (`<prefix>pose.<name>`): `scripts/lib/poseRig.ts` cuts each
  pony's `stand` frame into a body and four legs (thigh and shin) at
  `legLine`, and `scripts/lib/poses.ts` lists the body tilt and leg angles of
  every standard pose. A pony that defines (or inherits from its parent
  character) its own `derive` recipe for a pose keeps that recipe instead.
- **Variant ponies** (`derpy.*`): `scripts/lib/variantArt.ts`
  takes the base pony's frames, paints over the old cutie mark and stamps
  accessories that follow the head and body. Frames stay in the base pony's
  colours so the variant's palettes keep working; accessory colours are fixed.
- **Stage props** (`prop.<look>`): `scripts/lib/propArt.ts`. An interactable
  whose `look` has a `prop.<look>` cell is drawn from it, bottom-centred on
  its box; other looks fall back to code-drawn shapes.

Hand-drawn replacements go above `generatedFrom`: draw a frame, add its cell
under the same name (or point the character's `cells` at it) and re-run the
bake so the generated copy is skipped or overwritten.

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
- `telegraph`: boxes drawn as a red "RANGE" warning while the frame shows
  (presentation only), e.g. the reach of a cinematic grab.
- `camera`: `{ "zoom": 1.6, "focus": "self" | "target" | "mid" }` pushes the
  camera in while the frame shows (presentation only).
- When `hurt` or `push` is left out, the default boxes for the posture are
  used.

### State (move)

```json
"aj_bronco": { "kind": "special", "posture": "stand", "anim": "a_rising",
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
- Supers whose input is a ground motion + `S` (such as `236S`) also fire from a plain `S` press in any direction; the full motion is tried first. Without enough meter the press shows "NEED MAGIC!" instead. Training mode keeps meters full.
- `throw`: `{ techWindow, damage, launch?, holdFrames?, direction?, hold?, anyState?, onGrab? }`.
  `hold: "inPlace"` leaves the victim where they stood, `anyState` also grabs
  victims in hitstun or blockstun, and `onGrab` switches the thrower to a
  cinematic state (which has its own `throw` for the hold time, damage and
  launch). See Twilight's `tw_spike` / `tw_spike_cine`.
- `cinematic`: names a scripted cutscene the renderer draws during the state
  (`src/engine/render/cinematics.ts`), e.g. `spikeGrowth`, `friendshipBlast`.
  The Mane 6 supers live in `cineMane.ts`: `ajTree`, `ajBarrage`,
  `rarityGown`, `rarityCritique`, `flutterBear`, `flutterHorde`,
  `pinkieBalloons`, `pinkieTank`, `dashRainboom`, `dashTornado`; Spike's and
  Derpy's in `cineFriends.ts`: `spikeScroll`, `spikeDragon`, `derpyVolcano`,
  `derpyMuffin`. Each one's
  hold time must match its `*_cine` state's `throw.holdFrames` (a test checks).
  Cutscenes can hide, move, spin, squash or tint either fighter; blood and
  smears follow the Cutscene Gore setting (Settings > Accessibility).
- Cutscene templates (`kit.*`, `src/engine/render/cineTemplates.ts`) are
  cutscenes made from data alone, for add-ons. Name one in `cinematic` and fill
  in `cineParams`; the timeline stretches to the state's `throw.holdFrames`
  (90 to 300 frames). Shared settings: `say` (a shout at the start), `end`
  (the finishing word), `colors` (theme colours, `#rrggbb`), `prop` (a prop
  name or a list: heart, star, note, apple, cone, bubble, bow, balloon,
  snowflake, rose, moon, crown, ..., see `PROPS`) and `words` (impact words).
  Templates and their own settings:

  | Template | What happens | Own settings |
  | --- | --- | --- |
  | `kit.rain` | props rain down and bury them | `finish`: giant, burst, bury; `count` |
  | `kit.trap` | a shell traps and lifts them, then breaks | `shell`: bubble, ice, crystal, cotton, bud, box, heart, balloon, ribbon; `finish`: pop, shatter, drop; `lift` |
  | `kit.beam` | a charge, then a huge beam | `width`; `char`: yes, no |
  | `kit.stampede` | a crowd charges over them | `kind`: ponies, butterflies, birds, waves, prop, cell (`cell`: one of the attacker's own cells); `count` |
  | `kit.barrage` | hit after hit from every side | `hits`; `style`: teleport, dash |
  | `kit.skyfall` | up into the sky and back down hard | `sky`: day, night, space, sunset, dream, sea |
  | `kit.whirl` | a whirlwind spins and flings them | `kind`: wind, water, petals, snow, fizz, notes |
  | `kit.drop` | a giant prop falls on them | `prop`, `size` |
  | `kit.transform` | turned into something, then smashed | `into`: stone, ice, candy, snowman, flower, gift, toy |
  | `kit.concert` | a stage, spotlights and sound waves | none |
  | `kit.portal` | a rift swallows them; hits in the void | none |
  | `kit.bloom` | vines and a giant flower that squeezes | `prop` (the flower) |
  | `kit.wave` | the attacker leaps off screen and surfs a wave across the arena | `colors` (default lava); `ride` (pose); `char`: yes, no |
  | `kit.pour` | gripped and fed molten stuff until they glow and melt | `colors` (default lava) |
  | `kit.flood` | a portal overhead drops an ocean on them | `colors` (portal rim) |
  | `kit.insideout` | a spell twists them until they turn inside out | none |
  | `kit.freeze` | gripped, frozen solid, lifted, dropped and shattered | `colors` (default ice) |
  | `kit.eons` | helpers raise an iceberg; years fly by; a skeleton thaws out | `helper` (attacker cell), `years` |
  | `kit.engulf` | the attacker turns into a cloud and smothers them | none |
  | `kit.wrath` | the attacker grows huge; lightning strikes again and again | `hits` |
  | `kit.toss` | a helper is hurled at them on a stream of fire | `cell` (attacker cell thrown); `colors` (fire) |
  | `kit.crush` | the attacker squashes them flat | `style`: sit, topple |
  | `kit.maul` | a pounce and a savage dust-up | none |
  | `kit.landslide` | rocks pour down, or a whole landmass falls | `kind`: slide, continent |
  | `kit.pin` | speared, pinned to a wall and pecked over and over | `hits` |

  Melting, smears, shattering and the inside-out finish only show blood with
  Cutscene Gore on; otherwise they end charred, flattened or pink.

  Example (`public/addons-sample/g1-pack/characters/minty.json`):
  `"cinematic": "kit.drop", "cineParams": { "prop": "sock", "size": 60, "say": "Found my sock!", "end": "DARNED!" }`.

### Hit

`damage, chip?, minDamage?, hitstun, blockstun, hitstop?, guard (high|low|mid|overhead|unblockable), pushback?, launch?, airLaunch?, knockdown (soft|hard|false), groundBounce?, wallBounce?, otg?, juggleCost?, meterGain?, spark (light|medium|heavy|special|super), sfx?, shake?, airUnblockable?`

### Command

```json
{ "name": "Magic Bolt", "input": "236L", "state": "tw_bolt", "priority": 10 }
```

Input notation uses numpad directions relative to facing (6 = forward), with
these additions:

- `[4]6M`: charge back, then forward.
- `66`: double tap.
- `j.L`: in the air.

`"chainOnly": true` makes a command a target-combo follow-up: it only works
when the previous move lists its state in `chain`, so one button can do
different things mid-combo (Twilight: M, then M, then H). Projectiles take
`rehit` (frames between hits on the same target) and `look`
(`orb`, `star`) as well.
- `L+M`: two buttons together.
- `S`: special button.
- `A`: awaken button.
- `I`: interact button.

When several commands match, the higher priority wins.

### Awakening

```json
"awakening": { "name": "Alicorn Ascension", "mode": "install",
  "trigger": { "type": "meter", "resource": "meter", "cost": 100 },
  "durationFrames": 600, "palette": "alicorn", "damageMultiplier": 1.15,
  "statOverrides": { "walkSpeed": 1.8 }, "stateOverrides": { "tw_bolt": "tw_bolt_aw" },
  "superFreeze": 40, "invulnFrames": 30, "auraColor": "#ffb020" }
```

- Triggers: `meter`, `lowHp` (`thresholdPercent`) or `stacks`.
- `durationFrames: 0` makes it last the rest of the round.
- `stateOverrides` swaps moves while awakened.
- `bodyScale: [x, y]` (visual only) draws the fighter wider/taller while
  awakened, growing in over the first 24 frames (Spike's Greed Mode).
- `spritePrefix` (visual only) draws the fighter from cells with this prefix
  while awakened, for a different body (`"g1b_eminence.awake."`: the Mountain
  on legs). The prefix needs the same frames as the normal one.
- `look: { text?, textColor?, jaw? }` (visual only) floats a caption over the
  head now and then and draws a sharp jawline at the `head` anchor (Derpy's
  Locked In: `"*mewing*"`).
- `palette` must name one of the character's own palettes. The validator
  checks this.

## Stages (`mlb.stage/1`)

```json
{ "schema": "mlb.stage/1", "id": "ponyville", "name": "...", "initialLayout": "floor",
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
  `particles`, `stars`, `clouds` or `image`, plus the Equestria set pieces
  `hills`, `houses` (Ponyville cottages), `trees` (apple trees), `castle`
  (Canterlot spires), `cloudfloor`, `rainbowfalls`, `fence`, `sea`,
  `lighthouse`, `grass`, `planks`, `sun` and `balloons`. The colour slots of
  each set piece are listed at the top of `src/engine/render/ponyLayers.ts`.
  Other layer fields:
  - `parallax`: 0 means fixed to the screen, 1000 means it moves with the
    floor.
  - `scroll` and `animated`: turned off by the static-parallax setting.
  - `foreground`: draws the layer in front of the fighters.
- **Hazards**: `timed` (period/offset) or `proximity` (radius/cooldown). They
  telegraph first, then stay active for a while. Without `sprites` they draw
  as a vent; with `sprites` they draw atlas cells (or `fx.*` effects):

  ```json
  "sprites": { "atlas": "equestria", "idle": ["critters.pink0", "critters.pink1"],
               "warn": ["critters.pinkEvil0"], "active": ["critters.pinkEvil1"],
               "y": 52, "activeY": 22, "bob": 3 }
  ```

  `y` is the height above the ground, `activeY` the height while active (a
  parasprite swooping down, an apple falling) and `bob` an idle hover.
- **Interactable `look`**: `block` (default), `applecrate`, `haybale`, `rope`,
  `trampoline`, `cloud`, `cake` or `barrel`. Presentation only.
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

- `economy.json`: `currencyName` (`"Bits"`), `currencySymbol`, `startingBalance`, and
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
  An entry with `"extend": true` and an existing `id` only adds its `gifts`
  to that holiday (how add-ons hand out characters at core events).
- `achievements.json`: each achievement watches a profile stat counter
  (`stat`, `goal`) and can have a `reward` and a `category`. It can also be
  `hidden`.
- Rewards: `{ type: currency|character|palette|stage|achievement|item, amount?, id?, character? }`.

**Sandbox mode** (Settings → Data) unlocks everything and turns off spending
without changing the saved balance.

## Arcade and story

```json
{ "ladders": [ { "id": "classic", "name": "Classic Ladder", "stages": [
    { "opponent": "dash", "stage": "cloudsdale", "difficulty": 3, "rivalCallout": "Ten seconds flat!" },
    { "opponent": "twilight", "stage": "canterlot", "difficulty": 7, "modifiers": { "opponentAwakened": true } } ],
  "clearReward": { "type": "currency", "amount": 400 } } ] }
```

```json
{ "chapters": [ { "id": "ch2a", "title": "...", "requires": ["ch1"], "next": [],
    "beatsBefore": [ { "speaker": "Applejack", "text": "...", "portrait": "applejack" } ],
    "fight": { "player": "twilight", "opponent": "applejack", "stage": "sweet_apple_acres", "difficulty": 5,
               "modifiers": { "startingMeter": 100, "opponentAwakened": false } },
    "beatsAfter": [ ... ], "reward": { "type": "character", "id": "derpy" } } ] }
```

A chapter becomes available once every chapter in its `requires` list is
complete. Branches form when two chapters require the same parent.

## User data files

| File | Contents |
| --- | --- |
| `settings.json` | `SettingsManager` data (versioned; unknown keys dropped, missing keys defaulted). The `online` group holds `playerName`, `serverUrl`, `iceServers`, `relayFallback`, `lanPort` and `netHud` (see [NETWORKING.md](NETWORKING.md#settings-settingsjson--online)) |
| `saves/profile.json` | balance, unlocked characters/palettes/stages, stats counters, achievements, claimed gifts, arcade clears, story progress, disabled add-ons |
| `replays/<stamp>_<chars>.json` | `mlb.replay/1`: setup, add-on sim fingerprint, modifiers, RLE inputs, final checksum |
