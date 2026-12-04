import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { AddonLoader } from '../src/engine/addons/addonLoader';
import { ADDON_MIN_UNLOCK_COST } from '../src/engine/data/characterLoader';
import { HookRegistry } from '../src/engine/addons/hooks';
import { IN_DOWN, IN_RIGHT, IN_SPECIAL } from '../src/engine/core/input';
import type { ContentRegistry } from '../src/engine/data/registry';
import { PROPS, TEMPLATE_HOLD, TEMPLATES } from '../src/engine/render/cineTemplates';
import { createWorld, step } from '../src/engine/sim/simulate';
import { CS, MOVE_BASE, PHASE, type MatchContext, type WorldState } from '../src/engine/sim/types';
import { SEEDED_FILE, seedBundledAddons } from '../electron/paths';
import { ROOT, fsFetch, loadRegistry, makeCtx, mashInputs } from './helpers';

const PACK = join(ROOT, 'public/addons-sample/g1-pack');
const manifest = JSON.parse(readFileSync(join(PACK, 'addon.json'), 'utf8'));
const files: string[] = manifest.contributes.characters;
const raw = files.map((f) => JSON.parse(readFileSync(join(PACK, f), 'utf8')));
const ids: string[] = raw.map((c) => c.id);

async function withPack(): Promise<ContentRegistry> {
  const reg = await loadRegistry();
  const loader = new AddonLoader(reg, new HookRegistry(), fsFetch, async () => ({}), () => {});
  const [rec] = await loader.loadAll([{ folder: 'g1-pack', manifest, manifestError: null, baseUrl: 'addons-sample/g1-pack/' }], new Set());
  expect(rec!.errors).toEqual([]);
  expect(rec!.status).toBe('loaded');
  return reg;
}

const stateName = (ctx: MatchContext, w: WorldState, slot: number) => {
  const f = w.fighters[slot]!;
  return f.state >= MOVE_BASE ? ctx.chars[slot]!.states[f.state - MOVE_BASE]!.name : `core:${f.state}`;
};

describe('G1 Pack', () => {
  it('has 32 ponies: 13 earth, 10 pegasi, 9 unicorns', () => {
    expect(ids.length).toBe(32);
    expect(new Set(ids).size).toBe(32);
    const kinds = raw.map((c) => c.groups[1]);
    expect(kinds.filter((k) => k === 'earth').length).toBe(13);
    expect(kinds.filter((k) => k === 'pegasus').length).toBe(10);
    expect(kinds.filter((k) => k === 'unicorn').length).toBe(9);
  });

  it('loads every pony from the add-on with the pack atlas', async () => {
    const reg = await withPack();
    for (const id of ids) {
      const c = reg.characters.get(id);
      expect(c, id).toBeTruthy();
      expect(c!.sprite.type === 'sheet' && c!.sprite.atlas).toBe('g1pack');
      expect(c!.lockedByDefault, `${id} locked`).toBe(true);
      expect(c!.unlockCost).toBeGreaterThanOrEqual(600);
    }
    expect(reg.atlases.get('g1pack')?.origin).toBe('g1-pack');
  });

  it('gives each pony its own names, combo, specials, awakening and two template supers', () => {
    const superNames = new Set<string>();
    const awakenings = new Set<string>();
    for (const c of raw) {
      const supers = c.commands.filter((m: { input: string }) => m.input === '236S');
      expect(supers.length, c.id).toBe(2);
      expect(supers[0].requiresAwakening, c.id).toBe(true);
      const templates = new Set<string>();
      for (const s of supers) {
        superNames.add(s.name);
        const cine = c.states[c.states[s.state].throw.onGrab];
        expect(cine.cinematic in TEMPLATES, `${c.id} ${cine.cinematic}`).toBe(true);
        templates.add(cine.cinematic);
        const hold = cine.throw.holdFrames;
        expect(hold).toBeGreaterThanOrEqual(TEMPLATE_HOLD[0]);
        expect(hold).toBeLessThanOrEqual(TEMPLATE_HOLD[1]);
        // The attacker's act-out lasts the whole cutscene.
        const len = c.animations[cine.anim].frames.reduce((n: number, f: { ticks: number }) => n + f.ticks, 0);
        expect(len).toBeGreaterThanOrEqual(hold);
        const prop = cine.cineParams.prop;
        for (const p of prop === undefined ? [] : [prop].flat()) expect(PROPS, `${c.id} prop ${p}`).toContain(p);
        expect(typeof cine.cineParams.say).toBe('string');
      }
      expect(templates.size, `${c.id} supers use two different cutscenes`).toBe(2);
      expect(c.commands.filter((m: { chainOnly?: boolean }) => m.chainOnly).length).toBe(2);
      expect(c.commands.filter((m: { state: string }) => m.state.startsWith('g1_sp')).length).toBe(3);
      awakenings.add(c.awakening.name);
      expect(c.palettes.map((p: { id: string }) => p.id)).toEqual(['default', 'alt', 'awake']);
      expect(Object.keys(c.palettes[1].map).length, `${c.id} alt palette`).toBeGreaterThan(2);
    }
    expect(superNames.size).toBe(64);
    expect(awakenings.size).toBe(32);
  });

  it('every super grabs, holds the opponent through its cutscene, then hits hard', async () => {
    const reg = await withPack();
    for (const id of ids) {
      for (const awakened of [false, true]) {
        const ctx = makeCtx(reg, [id, 'applejack'], 'training_grid');
        const w = createWorld(ctx);
        for (let i = 0; i < 95; i++) step(ctx, w, [0, 0]);
        expect(w.phase).toBe(PHASE.FIGHT);
        const [me, foe] = w.fighters as [WorldState['fighters'][0], WorldState['fighters'][0]];
        me.res[0] = 3000;
        if (awakened) me.awakened = 600;
        foe.x = me.x + 70 * 256;
        const hp = foe.hp;
        for (const i of [IN_DOWN, IN_DOWN | IN_RIGHT, IN_RIGHT | IN_SPECIAL]) step(ctx, w, [i, 0]);
        const want = awakened ? 'g1_superb' : 'g1_supera';
        expect(stateName(ctx, w, 0), `${id} awakened=${awakened}`).toBe(want);
        let grabbed = false;
        for (let i = 0; i < 80 && !grabbed; i++) {
          step(ctx, w, [0, 0]);
          grabbed = stateName(ctx, w, 0) === `${want}_cine`;
        }
        expect(grabbed, `${id} ${want} grabs`).toBe(true);
        const hold = ctx.chars[0]!.states[me.state - MOVE_BASE]!.throwDef!.holdFrames;
        for (let i = 0; i < hold - 10; i++) step(ctx, w, [0, 0]);
        expect(foe.state, `${id} held`).toBe(CS.THROWN);
        expect(foe.hp).toBe(hp);
        for (let i = 0; i < 40; i++) step(ctx, w, [0, 0]);
        expect(hp - foe.hp, `${id} ${want} damage`).toBeGreaterThan(awakened ? 330 : 260);
      }
    }
  }, 60_000);
});

describe('add-on fighters', () => {
  it('are always locked and cost bits, even if their file says otherwise', async () => {
    const reg = await loadRegistry();
    const raw = JSON.parse(readFileSync(join(PACK, 'characters/minty.json'), 'utf8'));
    const free = reg.addCharacter({ ...raw, id: 'freebie', lockedByDefault: false, unlockCost: 0 }, 'some-pack');
    expect(free.lockedByDefault).toBe(true);
    expect(free.unlockCost).toBe(ADDON_MIN_UNLOCK_COST);
    expect(reg.characters.get('twilight')!.lockedByDefault).toBe(false);
  });
});

describe('G1 Pack smoke', () => {
  it('every pony survives a button-mashing match against each kind', async () => {
    const reg = await withPack();
    ids.forEach((id, n) => {
      const ctx = makeCtx(reg, [id, ids[(n + 13) % ids.length]!], 'ponyville', 77 + n);
      const w = createWorld(ctx);
      for (const frame of mashInputs(n + 1, 1500, 2)) step(ctx, w, frame);
      expect(Number.isFinite(w.fighters[0]!.x)).toBe(true);
    });
  }, 60_000);
});

describe('bundled pack seeding', () => {
  const pack = (root: string, name: string, version: string) => {
    mkdirSync(join(root, name), { recursive: true });
    writeFileSync(join(root, name, 'addon.json'), JSON.stringify({ version }));
  };

  it('hands each pack out once, updates newer ones and respects deletions', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mlb-seed-'));
    try {
      const src = join(tmp, 'bundled');
      const dst = join(tmp, 'addons');
      mkdirSync(dst);
      pack(src, 'winter-frost-pack', '1.1.0');
      // An older install: the frost pack was copied before seeding was tracked.
      pack(dst, 'winter-frost-pack', '1.1.0');
      writeFileSync(join(dst, 'winter-frost-pack', 'mine.txt'), 'user file');
      // An update ships a new pack.
      pack(src, 'g1-pack', '1.0.0');
      expect(seedBundledAddons(src, dst)).toEqual(['g1-pack']);
      expect(existsSync(join(dst, 'g1-pack', 'addon.json'))).toBe(true);
      expect(existsSync(join(dst, 'winter-frost-pack', 'mine.txt'))).toBe(true);
      // Deleted by the user: stays deleted.
      rmSync(join(dst, 'g1-pack'), { recursive: true });
      expect(seedBundledAddons(src, dst)).toEqual([]);
      expect(existsSync(join(dst, 'g1-pack'))).toBe(false);
      // Disabled ("_" prefix) and then a newer version ships: updated in place, still disabled.
      pack(src, 'g1-pack', '1.0.0');
      rmSync(join(dst, SEEDED_FILE));
      pack(dst, '_winter-frost-pack', '1.0.0');
      rmSync(join(dst, 'winter-frost-pack'), { recursive: true });
      pack(src, 'winter-frost-pack', '1.2.0');
      expect(seedBundledAddons(src, dst).sort()).toEqual(['g1-pack', 'winter-frost-pack']);
      expect(JSON.parse(readFileSync(join(dst, '_winter-frost-pack', 'addon.json'), 'utf8')).version).toBe('1.2.0');
      expect(readdirSync(dst).sort()).toEqual([SEEDED_FILE, '_winter-frost-pack', 'g1-pack']);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
