import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { AddonLoader } from '../src/engine/addons/addonLoader';
import { HookRegistry } from '../src/engine/addons/hooks';
import { IN_DOWN, IN_RIGHT, IN_SPECIAL } from '../src/engine/core/input';
import type { ContentRegistry } from '../src/engine/data/registry';
import { createMatchContext } from '../src/engine/modes/matchFactory';
import { PROPS, TEMPLATE_HOLD, TEMPLATES } from '../src/engine/render/cineTemplates';
import { createWorld, step } from '../src/engine/sim/simulate';
import { CS, MOVE_BASE, PHASE, type MatchContext, type WorldState } from '../src/engine/sim/types';
import { ROOT, fsFetch, loadRegistry, makeCtx, mashInputs } from './helpers';

const PACK = join(ROOT, 'public/addons-sample/g1b-pack');
const manifest = JSON.parse(readFileSync(join(PACK, 'addon.json'), 'utf8'));
const atlas = JSON.parse(readFileSync(join(PACK, 'sprites/g1b.atlas.json'), 'utf8'));
const raw = (manifest.contributes.characters as string[]).map((f) => JSON.parse(readFileSync(join(PACK, f), 'utf8')));
const ids: string[] = raw.map((c) => c.id);
async function withPack(): Promise<ContentRegistry> {
  const reg = await loadRegistry();
  const loader = new AddonLoader(reg, new HookRegistry(), fsFetch, async () => ({}), () => {});
  const [rec] = await loader.loadAll([{ folder: 'g1b-pack', manifest, manifestError: null, baseUrl: 'addons-sample/g1b-pack/' }], new Set());
  expect(rec!.errors).toEqual([]);
  expect(rec!.status).toBe('loaded');
  return reg;
}

const stateName = (ctx: MatchContext, w: WorldState, slot: number) => {
  const f = w.fighters[slot]!;
  return f.state >= MOVE_BASE ? ctx.chars[slot]!.states[f.state - MOVE_BASE]!.name : `core:${f.state}`;
};

describe('G1 Pack Part 2', () => {
  it('has the 13 requested characters, all locked and drawn from the pack atlas', async () => {
    expect(ids.sort()).toEqual(['bray', 'catrina', 'crabnasty', 'crank', 'crunch', 'dragongang', 'erebus', 'eminence', 'gnash', 'grogar', 'lavan', 'mimic', 'ruff'].sort());
    const reg = await withPack();
    for (const c of raw) {
      const got = reg.characters.get(c.id)!;
      expect(got.sprite.type === 'sheet' && got.sprite.atlas).toBe('g1bpack');
      expect(got.lockedByDefault).toBe(true);
      expect(atlas.cells[`g1b_${c.id}.mark`], `${c.id} mark`).toBeTruthy();
    }
  });

  it('gives each one two different template supers and awakened forms where their body changes', () => {
    for (const c of raw) {
      const supers = c.commands.filter((m: { input: string }) => m.input === '236S');
      expect(supers.length, c.id).toBe(2);
      const templates = new Set<string>();
      for (const s of supers) {
        const cine = c.states[c.states[s.state].throw.onGrab];
        expect(cine.cinematic in TEMPLATES, `${c.id} ${cine.cinematic}`).toBe(true);
        templates.add(cine.cinematic);
        expect(cine.throw.holdFrames).toBeGreaterThanOrEqual(TEMPLATE_HOLD[0]);
        expect(cine.throw.holdFrames).toBeLessThanOrEqual(TEMPLATE_HOLD[1]);
        const prop = cine.cineParams.prop;
        for (const p of prop === undefined ? [] : [prop].flat()) expect(PROPS).toContain(p);
        for (const k of ['cell', 'helper']) if (cine.cineParams[k]) expect(atlas.cells[`g1b_${c.id}.${cine.cineParams[k]}`], `${c.id} ${k}`).toBeTruthy();
      }
      expect(templates.size, c.id).toBe(2);
      const pre = c.awakening.spritePrefix;
      if (pre) for (const f of ['stand', 'walk1', 'pose.jab1', 'pose.cast1', 'pose.knockdown']) expect(atlas.cells[pre + f], `${pre}${f}`).toBeTruthy();
      for (const target of Object.values(c.awakening.stateOverrides ?? {})) expect(c.states[target as string], `${c.id} -> ${target}`).toBeTruthy();
    }
    const forms = raw.filter((c) => c.awakening.spritePrefix).map((c) => c.id).sort();
    expect(forms).toEqual(['crunch', 'dragongang', 'eminence', 'erebus', 'gnash', 'grogar'].sort());
  });

  it('the Mountain cannot walk until his legs come out', async () => {
    const reg = await withPack();
    const m = reg.characters.get('eminence')!;
    expect(m.stats.walk).toBe(0);
    expect(m.stats.dash).toBe(0);
    expect(m.awakening!.stats.walk).toBeGreaterThan(256);
  });

  it('the Mimic fights as a copy of its opponent, supers included', async () => {
    const reg = await withPack();
    const ctx = createMatchContext(reg, new HookRegistry(), { characters: ['mimic', 'rarity'], stage: 'training_grid', seed: 1, roundsToWin: 2, roundSeconds: 99, competitive: false });
    const me = ctx.chars[0]!, rarity = reg.characters.get('rarity')!;
    expect(me.name).toBe('Mimic');
    expect(me.mimicOf).toBe('rarity');
    expect(me.states.map((s) => s.name)).toEqual(rarity.states.map((s) => s.name));
    expect(me.sprite).toEqual(rarity.sprite);
    // Two mimics have nobody to copy and stay chests.
    const both = createMatchContext(reg, new HookRegistry(), { characters: ['mimic', 'mimic'], stage: 'training_grid', seed: 1, roundsToWin: 2, roundSeconds: 99, competitive: false });
    expect(both.chars[0]!.mimicOf).toBeUndefined();
  });

  it('every super grabs, holds through its cutscene, then hits hard', async () => {
    const reg = await withPack();
    for (const id of ids.filter((i) => i !== 'mimic')) {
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
        const want = awakened ? 'g1b_superb' : 'g1b_supera';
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

  it('everyone survives a button-mashing match', async () => {
    const reg = await withPack();
    ids.forEach((id, n) => {
      const ctx = makeCtx(reg, [id, ids[(n + 5) % ids.length]!], 'ponyville', 31 + n);
      const w = createWorld(ctx);
      for (const frame of mashInputs(n + 3, 1500, 2)) step(ctx, w, frame);
      expect(Number.isFinite(w.fighters[0]!.x)).toBe(true);
    });
  }, 60_000);
});
