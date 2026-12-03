import { describe, expect, it } from 'vitest';
import { createWorld, snapshot, step, worldChecksum } from '../src/engine/sim/simulate';
import { CS, PHASE } from '../src/engine/sim/types';
import { IN_DOWN, IN_LIGHT, IN_RIGHT, IN_HEAVY, IN_AWAKEN } from '../src/engine/core/input';
import { loadRegistry, makeCtx, mashInputs } from './helpers';

describe('content loading', () => {
  it('compiles every bundled character and stage without errors', async () => {
    const reg = await loadRegistry();
    expect(reg.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect([...reg.characters.keys()]).toEqual([
      'twilight', 'dash', 'pinkie', 'applejack', 'rarity', 'fluttershy', 'spike', 'honeybolt', 'crescent',
      'starlight', 'trixie', 'lightningdust', 'derpy', 'pipp', 'izzy',
    ]);
    expect([...reg.stages.keys()]).toEqual(['ponyville', 'sweet_apple_acres', 'canterlot', 'cloudsdale', 'everfree', 'maretime_bay', 'training_grid']);
    const twi = reg.characters.get('twilight')!;
    expect(twi.awakening?.triggerType).toBe('meter');
    // The ponies on the sprite sheet are free; everyone else costs bits.
    for (const c of reg.characters.values()) expect(c.lockedByDefault, c.id).toBe(!['twilight', 'dash', 'pinkie', 'applejack', 'rarity', 'fluttershy', 'spike', 'honeybolt', 'crescent'].includes(c.id));
    expect(reg.economy.currencyName).toBe('Bits');
    // Variants inherit their parent's moves but keep their own name.
    const trixie = reg.characters.get('trixie')!;
    expect(trixie.name).toBe('Trixie');
    expect(trixie.commands.length).toBeGreaterThan(5);
    // Commands are sorted so supers/specials are checked before normals.
    const first = twi.states[twi.commands[0]!.state - 100]!;
    expect(first.kind).toBe(3); // MOVE_KIND.super
    expect(twi.commands[twi.commands.length - 1]!.buttons).not.toBe(0);
  });
});

describe('determinism', () => {
  it('produces bit-identical worlds from identical inputs', async () => {
    const reg = await loadRegistry();
    for (const pair of [['twilight', 'dash'], ['trixie', 'applejack'], ['dash', 'applejack']]) {
      const ctxA = makeCtx(reg, pair);
      const ctxB = makeCtx(reg, pair);
      const a = createWorld(ctxA);
      const b = createWorld(ctxB);
      const inputs = mashInputs(99, 3000, 2);
      for (let f = 0; f < inputs.length; f++) {
        step(ctxA, a, inputs[f]!);
        step(ctxB, b, inputs[f]!);
        if (f % 97 === 0) expect(worldChecksum(a)).toBe(worldChecksum(b));
      }
      expect(worldChecksum(a)).toBe(worldChecksum(b));
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });

  it('keeps every numeric state field an integer', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, ['twilight', 'trixie']);
    const w = createWorld(ctx);
    const inputs = mashInputs(7, 2000, 2);
    const check = (v: unknown, path: string): void => {
      if (typeof v === 'number') {
        if (!Number.isInteger(v)) throw new Error(`non-integer at ${path}: ${v}`);
      } else if (Array.isArray(v)) v.forEach((x, i) => check(x, `${path}[${i}]`));
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) check(x, `${path}.${k}`);
    };
    for (const inp of inputs) {
      step(ctx, w, inp);
      check(w, 'world');
    }
  });

  it('snapshot/restore resumes identically', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, ['applejack', 'dash']);
    const w = createWorld(ctx);
    const inputs = mashInputs(3, 1200, 2);
    for (let f = 0; f < 600; f++) step(ctx, w, inputs[f]!);
    const snap = snapshot(w);
    const sumAt600 = worldChecksum(w);
    for (let f = 600; f < 1200; f++) step(ctx, w, inputs[f]!);
    const end = worldChecksum(w);
    const restored = snapshot(snap);
    expect(worldChecksum(restored)).toBe(sumAt600);
    for (let f = 600; f < 1200; f++) step(ctx, restored, inputs[f]!);
    expect(worldChecksum(restored)).toBe(end);
  });
});

describe('combat basics', () => {
  function fightReady(reg: Awaited<ReturnType<typeof loadRegistry>>, chars = ['twilight', 'applejack']) {
    const ctx = makeCtx(reg, chars, 'training_grid');
    const w = createWorld(ctx);
    for (let i = 0; i < 95; i++) step(ctx, w, [0, 0]);
    expect(w.phase).toBe(PHASE.FIGHT);
    return { ctx, w };
  }

  it('walks, attacks and deals damage', async () => {
    const reg = await loadRegistry();
    const { ctx, w } = fightReady(reg);
    const p2hp = w.fighters[1]!.hp;
    // walk forward until close
    let guard = 0;
    while (w.fighters[1]!.x - w.fighters[0]!.x > 18 * 256 && guard++ < 200) step(ctx, w, [IN_RIGHT, 0]);
    expect(w.fighters[0]!.x).toBeGreaterThan(-50 * 256);
    expect(w.fighters[0]!.state).toBe(CS.WALK_F);
    // jab repeatedly
    for (let i = 0; i < 60; i++) step(ctx, w, [i % 12 === 0 ? IN_LIGHT : 0, 0]);
    expect(w.fighters[1]!.hp).toBeLessThan(p2hp);
    expect(w.fighters[0]!.damageDealt).toBeGreaterThan(0);
  });

  it('blocks when holding back and takes only chip from specials', async () => {
    const reg = await loadRegistry();
    const { ctx, w } = fightReady(reg, ['twilight', 'dash']);
    const before = w.fighters[1]!.hp;
    // Ember: 236L fireball. Zephyr (facing left) holds back = RIGHT.
    const seq = [IN_DOWN, IN_DOWN | IN_RIGHT, IN_RIGHT, IN_RIGHT | IN_LIGHT];
    for (const s of seq) step(ctx, w, [s, IN_RIGHT]);
    for (let i = 0; i < 80; i++) step(ctx, w, [0, IN_RIGHT]);
    const z = w.fighters[1]!;
    expect(z.hp).toBeLessThan(before);
    expect(before - z.hp).toBeLessThanOrEqual(12); // chip only
  });

  it('activates a meter Awakening and changes stats', async () => {
    const reg = await loadRegistry();
    const { ctx, w } = fightReady(reg, ['twilight', 'dash']);
    w.fighters[0]!.res[0] = 3000;
    step(ctx, w, [IN_AWAKEN, 0]);
    // Super-freeze frames pass, then the install is active.
    for (let i = 0; i < 50; i++) step(ctx, w, [0, 0]);
    expect(w.fighters[0]!.awakened).toBeGreaterThan(0);
    expect(w.fighters[0]!.res[0]).toBe(1500); // 3000 - Alicorn Ascension's 1500
  });

  it('launcher juggles then knocks down', async () => {
    const reg = await loadRegistry();
    const { ctx, w } = fightReady(reg, ['twilight', 'applejack']);
    w.fighters[0]!.x = -10 * 256;
    w.fighters[1]!.x = 10 * 256;
    step(ctx, w, [IN_DOWN | IN_RIGHT | IN_HEAVY, 0]);
    let launched = false;
    let knocked = false;
    for (let i = 0; i < 160; i++) {
      step(ctx, w, [0, 0]);
      if (w.fighters[1]!.state === CS.HIT_AIR) launched = true;
      if (w.fighters[1]!.state === CS.KNOCKDOWN) knocked = true;
    }
    expect(launched).toBe(true);
    expect(knocked).toBe(true);
  });

  it('finishes a full match with a winner', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, ['twilight', 'dash'], 'ponyville', 5, { roundSeconds: 20 });
    const w = createWorld(ctx);
    const inputs = mashInputs(11, 20000, 2);
    let f = 0;
    while (w.phase !== PHASE.MATCH_END && f < inputs.length) step(ctx, w, inputs[f++]!);
    expect(w.phase).toBe(PHASE.MATCH_END);
    expect(w.matchWinner === -1 || w.matchWinner === 0 || w.matchWinner === 1).toBe(true);
  });
});
