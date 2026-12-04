import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { AddonLoader } from '../src/engine/addons/addonLoader';
import { HookRegistry } from '../src/engine/addons/hooks';
import { IN_DOWN, IN_RIGHT, IN_SPECIAL } from '../src/engine/core/input';
import type { ContentRegistry } from '../src/engine/data/registry';
import { PROPS, TEMPLATE_HOLD, TEMPLATES } from '../src/engine/render/cineTemplates';
import { createWorld, step } from '../src/engine/sim/simulate';
import { CS, MOVE_BASE, PHASE, type MatchContext, type WorldState } from '../src/engine/sim/types';
import { ROOT, fsFetch, loadRegistry, makeCtx, mashInputs } from './helpers';

const PACK = join(ROOT, 'public/addons-sample/g3-pack');
const manifest = JSON.parse(readFileSync(join(PACK, 'addon.json'), 'utf8'));
const raw = (manifest.contributes.characters as string[]).map((f) => JSON.parse(readFileSync(join(PACK, f), 'utf8')));
const ids: string[] = raw.map((c) => c.id);
async function withPack(): Promise<ContentRegistry> {
  const reg = await loadRegistry();
  const loader = new AddonLoader(reg, new HookRegistry(), fsFetch, async () => ({}), () => {});
  const [rec] = await loader.loadAll([{ folder: 'g3-pack', manifest, manifestError: null, baseUrl: 'addons-sample/g3-pack/' }], new Set());
  expect(rec!.errors).toEqual([]);
  expect(rec!.status).toBe('loaded');
  return reg;
}

const stateName = (ctx: MatchContext, w: WorldState, slot: number) => {
  const f = w.fighters[slot]!;
  return f.state >= MOVE_BASE ? ctx.chars[slot]!.states[f.state - MOVE_BASE]!.name : `core:${f.state}`;
};

describe('G3 Pack', () => {
  it('has 32 ponies: 17 earth, 7 pegasi, 8 unicorns', () => {
    expect(new Set(ids).size).toBe(32);
    const kinds = raw.map((c) => c.groups[1]);
    expect(kinds.filter((k) => k === 'earth').length).toBe(17);
    expect(kinds.filter((k) => k === 'pegasus').length).toBe(7);
    expect(kinds.filter((k) => k === 'unicorn').length).toBe(8);
    expect(raw.every((c) => c.groups[0] === 'g3')).toBe(true);
  });

  it('loads every pony locked, priced in bits, with the pack atlas', async () => {
    const reg = await withPack();
    for (const c of raw) {
      const got = reg.characters.get(c.id)!;
      expect(got, c.id).toBeTruthy();
      expect(got.sprite.type === 'sheet' && got.sprite.atlas).toBe('g3pack');
      expect(got.lockedByDefault).toBe(true);
      expect(got.giftOnly).toBe(false);
      expect(got.unlockCost).toBeGreaterThanOrEqual(600);
    }
    expect(reg.atlases.get('g3pack')?.origin).toBe('g3-pack');
  });

  it('gives each pony its own names, combo, specials, awakening and two template supers', () => {
    const superNames = new Set<string>();
    const awakenings = new Set<string>();
    for (const c of raw) {
      const supers = c.commands.filter((m: { input: string }) => m.input === '236S');
      expect(supers.length, c.id).toBe(2);
      expect(supers[0].requiresAwakening).toBe(true);
      const templates = new Set<string>();
      for (const s of supers) {
        superNames.add(s.name);
        const cine = c.states[c.states[s.state].throw.onGrab];
        expect(cine.cinematic in TEMPLATES, `${c.id} ${cine.cinematic}`).toBe(true);
        templates.add(cine.cinematic);
        expect(cine.throw.holdFrames).toBeGreaterThanOrEqual(TEMPLATE_HOLD[0]);
        expect(cine.throw.holdFrames).toBeLessThanOrEqual(TEMPLATE_HOLD[1]);
        const prop = cine.cineParams.prop;
        for (const p of prop === undefined ? [] : [prop].flat()) expect(PROPS, `${c.id} prop ${p}`).toContain(p);
      }
      expect(templates.size, `${c.id} supers use two different cutscenes`).toBe(2);
      expect(c.commands.filter((m: { state: string }) => m.state.startsWith('g3_sp')).length).toBe(3);
      awakenings.add(c.awakening.name);
      expect(Object.keys(c.palettes[1].map).length, `${c.id} alt palette`).toBeGreaterThan(2);
    }
    expect(superNames.size).toBe(64);
    expect(awakenings.size).toBe(32);
  });

  it('every super grabs, holds through its cutscene, then hits hard', async () => {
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
        const want = awakened ? 'g3_superb' : 'g3_supera';
        expect(stateName(ctx, w, 0), `${id} awakened=${awakened}`).toBe(want);
        let grabbed = false;
        for (let i = 0; i < 80 && !grabbed; i++) {
          step(ctx, w, [0, 0]);
          grabbed = stateName(ctx, w, 0) === `${want}_cine`;
        }
        expect(grabbed, `${id} ${want} grabs`).toBe(true);
        const hold = ctx.chars[0]!.states[me.state - MOVE_BASE]!.throwDef!.holdFrames;
        for (let i = 0; i < hold - 10; i++) step(ctx, w, [0, 0]);
        expect(foe.state).toBe(CS.THROWN);
        for (let i = 0; i < 40; i++) step(ctx, w, [0, 0]);
        expect(hp - foe.hp, `${id} ${want} damage`).toBeGreaterThan(260);
      }
    }
  }, 90_000);

  it('every pony survives a button-mashing match', async () => {
    const reg = await withPack();
    ids.forEach((id, n) => {
      const ctx = makeCtx(reg, [id, ids[(n + 17) % ids.length]!], 'ponyville', 91 + n);
      const w = createWorld(ctx);
      for (const frame of mashInputs(n + 3, 1500, 2)) step(ctx, w, frame);
      expect(Number.isFinite(w.fighters[0]!.x)).toBe(true);
    });
  }, 60_000);
});
