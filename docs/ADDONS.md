# Writing add-ons

An add-on is a folder in the user's add-ons directory:

| Platform | Add-ons folder |
| --- | --- |
| Windows | `%APPDATA%\My Little Beatdown\addons` |
| macOS | `~/Library/Application Support/My Little Beatdown/addons` |
| Linux | `~/.config/My Little Beatdown/addons` |
| Any | Main Menu → Settings → Data → *Open add-ons folder*, or F1 then F10 in game |

Add-ons **supplement** the engine. They add content and register hooks
through documented extension points, and they never patch engine files.
Bundled assets stay read-only.

The packs in `public/addons-sample/` ship with the game. The desktop app
hands each one out once: new packs from an update are copied in on the next
launch, a newer version of a pack replaces the old copy, and a pack you
delete stays deleted (`addons/.seeded.json` remembers what was handed out).

**Winter Frost Pack** (`winter-frost-pack/`) contributes these:

- a pony (Frostbite, an original pegasus that `extends` Derpy)
- a frosty Fluttershy palette
- a stage (the Frozen North) with its own small sprite sheet for icicles
- a Frost matchup group
- an achievement
- an arcade ladder
- a story chapter
- a holiday
- three hooks

**G1 Pack** (`g1-pack/`) adds 32 classic Dream Valley ponies (13 earth
ponies, 10 pegasi, 9 unicorns) on one sprite sheet, a G1 matchup group and
the Dream Valley Gauntlet ladder. Every G1 pony is locked at first: buy them with bits earned by playing (600 each; Twilight (G1) and Galaxy 1000, Rosedust 1200, Majesty 1500). Each pony has a personal combo, three
specials, an awakening and two cinematic supers built from the cutscene
templates (see `kit.*` in `DATA_LAYOUT.md`), so add-on characters get full
cutscenes without any code. The pack is generated: `scripts/g1/roster.py`
(names, colours, marks), `npx vite-node scripts/g1-bake.ts` (sprites) and
`python3 scripts/g1/kits.py` (move sets).

## Folder layout

```
addons/
  winter-frost-pack/
    addon.json                 required manifest
    sprites/winter.atlas.json  atlas JSON + winter_sheet.png
    characters/frostbite.json
    stages/frozen_north.json
    palettes/fluttershy_frost.json
    matchup_chart.json
    achievements.json
    holidays.json
    arcade_ladders.json
    story_chapters.json
    scripts/hooks.js           ES module
  _old-pack/                   folders starting with "_" or "." are skipped
```

## `addon.json`

```json
{
  "schema": "mlb.addon/1",
  "id": "winter-frost-pack",
  "name": "Winter Frost Pack",
  "version": "1.0.0",
  "author": "You",
  "description": "What it adds.",
  "engine": ">=0.1.0 <1.0.0",
  "dependencies": { "some-other-pack": "^1.2.0" },
  "overrides": ["character:fluttershy"],
  "contributes": {
    "atlases": ["sprites/winter.atlas.json"],
    "characters": ["characters/frostbite.json"],
    "stages": ["stages/frozen_north.json"],
    "palettes": [ { "character": "fluttershy", "file": "palettes/fluttershy_frost.json" } ],
    "matchups": "matchup_chart.json",
    "achievements": "achievements.json",
    "holidays": "holidays.json",
    "arcadeLadders": "arcade_ladders.json",
    "storyChapters": "story_chapters.json",
    "scripts": ["scripts/hooks.js"]
  }
}
```

| Field | Rules |
| --- | --- |
| `id` | lowercase letters, digits, `-`, `_`, 2–48 characters, unique |
| `version` | semver (`1.0.0`) |
| `engine` | semver range; the add-on is rejected if the running engine does not satisfy it |
| `dependencies` | `{ id: range }`; loaded first; missing or incompatible dependencies mark the add-on as errored |
| `overrides` | `character:<id>` / `stage:<id>` / `atlas:<id>` you are allowed to replace. Without it, a clashing id is an error |
| `contributes.*` | paths relative to the add-on folder |

Each contribution is loaded on its own. If one file is broken, the add-on is
`partial` and the rest of its content still loads. Its status is one of
`loaded`, `partial`, `disabled` or `error`. You can see each add-on's status
and its errors in **Main Menu → Add-ons**, and in the F1 overlay by pressing
F9. Players can disable an add-on from that screen, and the choice is saved in
their profile.

The file formats are the same as core content. See
[DATA_LAYOUT.md](DATA_LAYOUT.md). Notes for add-on content:

- **Atlases** load before everything else, so your characters' `sprite.atlas`
  and your stages' hazard `sprites.atlas` can name them. The image path is
  relative to the atlas file. Atlas ids are global: prefix your cell names
  (`winter.icicle0`).
- **Characters** may `extends` the core template `base_pony` (standard
  movement, normals, throws and every derived pose) or an existing pony, as
  Frostbite does with Derpy, and then override palettes, sprites and
  moves. Give them `groups` that exist in some matchup chart, either core or
  your own, and an `announce` pronunciation if the name is unusual.
- **Add-on characters are always locked** until bought with bits, whatever
  their file says: `lockedByDefault` is forced on and `unlockCost` is at least
  300. Set your own `unlockCost` above that.
- **Palettes** for existing sheet characters are colour-swap maps
  (`{ id, name, map: { "#from": "#to" } }`). Run
  `npm run sprites -- preview <id>` and pick colours from the sheet, or read
  them from the character's own palettes.
- **Matchup charts** merge with the core chart. You can add new groups (for
  example `frost`) and relationships in both directions with the existing
  groups.
- **Holidays, achievements, ladders and chapters** are added by id. Story
  chapters can `requires` core chapters, and that is how branches are hooked
  in.

## Hook scripts

A script is an ES module whose default export receives the add-on API:

```js
export default function register(api) {
  api.log(`loaded on engine ${api.engineVersion}`);
  api.hooks.on('economy.modifyReward', (ctx) => ctx.amount);
}
```

`api` = `{ engineVersion, addonId, log(msg), hooks: { on(name, fn), names } }`.

| Hook | Context | Return | Runs |
| --- | --- | --- | --- |
| `sim.modifyDamage` | `damage, attackerSlot, defenderSlot, attackerCharacter, defenderCharacter, attackerGroups, defenderGroups, frame` | new integer damage | inside the deterministic sim, every hit |
| `sim.onAwaken` | `slot, character, frame` | – | inside the sim when a fighter awakens |
| `sim.onStageTick` | `frame, layout` | – | inside the sim, every frame |
| `hud.draw` | `g` (2D context of the 384x216 screen), `width, height, holiday, frame` | – | after the match HUD is drawn |
| `economy.modifyReward` | `amount, reason, playerCharacter` | new amount | whenever currency is awarded |
| `match.onEnd` | `winnerSlot, characters, mode` | – | once when a match finishes |

Hooks from several add-ons run in load order, and each one receives the
previous result. If a hook throws, it is caught and logged, and the value
passes through unchanged.

### Determinism rules for `sim.*` hooks

`sim.*` hooks run during rollback re-simulation and replay playback, which
can happen many times per displayed frame. They **must**:

- be pure functions of their arguments: no `Math.random`, `Date`,
  `performance`, DOM, network or storage
- use integer math only, for example `Math.trunc(damage * 950 / 1000)` for −5%
- keep no state between calls (closures that count things will desync)

`npm run validate:data -- <your addons folder>` runs every character twice
with your hooks installed and reports non-deterministic results.

Replays record a **sim fingerprint**: the sorted ids of the add-ons
with `sim.*` hooks. A replay recorded with a different set shows a warning.
Online play goes further. Each client sends a **compat fingerprint** when it
connects: the engine version, a hash of every compiled character, stage and
matchup chart, and the sim fingerprint. The server refuses joins to rooms with
a different fingerprint, and the room browser marks those rooms as
incompatible. Any add-on that adds or changes characters, stages or matchups
therefore has to be installed by everyone in the room. Presentation hooks
(`hud.draw`) and economy hooks are not part of either fingerprint.

## Checklist

1. Create `addons/<your-id>/addon.json`.
2. Add content files and list them under `contributes`.
3. Run `npm run validate:data -- path/to/addons` and get 0 errors.
4. Start the game, check Main Menu → Add-ons, then try your fighter in
   Training with F1 on to check its boxes and frame data.
