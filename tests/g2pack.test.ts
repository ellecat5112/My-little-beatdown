import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { AddonLoader } from '../src/engine/addons/addonLoader';
import { HookRegistry } from '../src/engine/addons/hooks';
import { IN_DOWN, IN_RIGHT, IN_SPECIAL } from '../src/engine/core/input';
import type { ContentRegistry } from '../src/engine/data/registry';
import { EconomyManager } from '../src/engine/economy/economy';
import { ProfileStore } from '../src/engine/economy/profile';
import { PROPS, TEMPLATE_HOLD, TEMPLATES } from '../src/engine/render/cineTemplates';
import { createWorld, step } from '../src/engine/sim/simulate';
import { CS, MOVE_BASE, PHASE, type MatchContext, type WorldState } from '../src/engine/sim/types';
import { ROOT, fsFetch, loadRegistry, makeCtx, mashInputs } from './helpers';

const PACK = join(ROOT, 'public/addons-sample/g2-pack');
const manifest = JSON.parse(readFileSync(join(PACK, 'addon.json'), 'utf8'));
const raw = (manifest.contributes.characters as string[]).map((f) => JSON.parse(readFileSync(join(PACK, f), 'utf8')));
const ids: string[] = raw.map((c) => c.id);
const g2 = raw.filter((c) => c.groups[0] === 'g2');
const holiday = raw.filter((c) => c.groups[0] === 'holiday');

async function withPack(): Promise<ContentRegistry> {
  const reg = await loadRegistry();
  const loader = new AddonLoader(reg, new HookRegistry(), fsFetch, async () => ({}), () => {});
  const [rec] = await loader.loadAll([{ folder: 'g2-pack', manifest, manifestError: null, baseUrl: 'addons-sample/g2-pack/' }], new Set());
  expect(rec!.errors).toEqual([]);
  expect(rec!.status).toBe('loaded');
  return reg;
}

const stateName = (ctx: MatchContext, w: WorldState, slot: number) => {
  const f = w.fighters[slot]!;
  return f.state >= MOVE_BASE ? ctx.chars[slot]!.states[f.state - MOVE_BASE]!.name : `core:${f.state}`;
};

describe('G2 Pack', () => {
  it('has 32 G2 ponies (16 earth, 6 pegasi, 10 unicorns) and 8 holiday ponies', () => {
    expect(new Set(ids).size).toBe(40);
    expect(g2.length).toBe(32);
    const kinds = g2.map((c) => c.groups[1]);
    expect(kinds.filter((k) => k === 'earth').length).toBe(16);
    expect(kinds.filter((k) => k === 'pegasus').length).toBe(6);
    expect(kinds.filter((k) => k === 'unicorn').length).toBe(10);
    expect(holiday.length).toBe(8);
  });

  it('loads every pony with the pack atlas; G2 ponies cost bits, holiday ponies are gift-only', async () => {
    const reg = await withPack();
    for (const c of raw) {
      const got = reg.characters.get(c.id)!;
      expect(got, c.id).toBeTruthy();
      expect(got.sprite.type === 'sheet' && got.sprite.atlas).toBe('g2pack');
      expect(got.lockedByDefault).toBe(true);
      expect(got.giftOnly, c.id).toBe(c.groups[0] === 'holiday');
      if (!got.giftOnly) expect(got.unlockCost).toBeGreaterThanOrEqual(600);
    }
    expect(reg.atlases.get('g2pack')?.origin).toBe('g2-pack');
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
      expect(c.commands.filter((m: { state: string }) => m.state.startsWith('g2_sp')).length).toBe(3);
      awakenings.add(c.awakening.name);
      expect(Object.keys(c.palettes[1].map).length, `${c.id} alt palette`).toBeGreaterThan(2);
    }
    expect(superNames.size).toBe(80);
    expect(awakenings.size).toBe(40);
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
        const want = awakened ? 'g2_superb' : 'g2_supera';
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

describe('holiday ponies', () => {
  it('are added to the core holidays as gifts, one per event', async () => {
    const reg = await withPack();
    for (const c of holiday) {
      const hosts = [...reg.holidays.values()].filter((h) => h.gifts.some((g) => g.type === 'character' && g.id === c.id));
      expect(hosts.length, c.id).toBe(1);
      // The core gifts are still there.
      expect(hosts[0]!.gifts.length).toBeGreaterThan(1);
      expect(hosts[0]!.origin).toBeNull();
    }
    expect(reg.issues.filter((i) => i.source === 'g2-pack')).toEqual([]);
  });

  it('cannot be bought, only gifted during their holiday', async () => {
    const reg = await withPack();
    const eco = new EconomyManager(new ProfileStore(null, 250), reg, new HookRegistry());
    eco.earn(100_000, 'test');
    expect(eco.unlockCharacter('pumpkinhex')).toEqual({ ok: false, reason: 'gift' });
    expect(eco.isCharacterUnlocked('pumpkinhex')).toBe(false);
    expect(eco.giftHolidayFor('pumpkinhex')).toBe('Nightmare Night');
    eco.clock.setOverride('2026-10-31');
    const w = eco.activeEvents().find((e) => e.holiday.id === 'nightmare_night')!;
    const gift = w.holiday.gifts.find((g) => g.id === 'pumpkinhex')!;
    expect(eco.claimGift(w, gift)).not.toBeNull();
    expect(eco.isCharacterUnlocked('pumpkinhex')).toBe(true);
    // The G2 ponies are ordinary shop unlocks.
    expect(eco.unlockCharacter('lightheart')).toEqual({ ok: true });
  });

  it('an extend entry for a missing holiday is a warning, not a crash', async () => {
    const reg = await loadRegistry();
    reg.addHolidays({ schema: 'mlb.holidays/1', holidays: [{ id: 'no_such_day', extend: true, gifts: [] } as never] }, 'x');
    expect(reg.holidays.has('no_such_day')).toBe(false);
    expect(reg.issues.some((i) => i.source === 'x' && i.severity === 'warning')).toBe(true);
  });
});
