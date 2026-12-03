import { describe, expect, it } from 'vitest';
import { IN_INTERACT, IN_SPECIAL } from '../src/engine/core/input';
import { LocalDriver } from '../src/engine/modes/matchDriver';
import { controllerCount } from '../src/engine/modes/matchFactory';
import { createWorld, step, worldChecksum } from '../src/engine/sim/simulate';
import { TAG_KO_DELAY } from '../src/engine/sim/tag';
import { CS, PHASE, type MatchContext, type WorldState } from '../src/engine/sim/types';
import { loadRegistry, makeCtx, mashInputs } from './helpers';

const FOUR = ['twilight', 'dash', 'pinkie', 'applejack'];

function toFight(ctx: MatchContext, w: WorldState): void {
  const n = controllerCount(ctx);
  while (w.phase !== PHASE.FIGHT) step(ctx, w, new Array(n).fill(0));
}

describe('battle rules', () => {
  it('defaults: 2 fighters versus, 3-4 free-for-all with one controller each', async () => {
    const reg = await loadRegistry();
    expect(makeCtx(reg, ['twilight', 'dash']).config.rules).toBe('versus');
    const ffa = makeCtx(reg, FOUR);
    expect(ffa.config.rules).toBe('ffa');
    expect(ffa.config.teams).toEqual([0, 1, 2, 3]);
    expect(controllerCount(ffa)).toBe(4);
    const tag = makeCtx(reg, FOUR, 'ponyville', 1, { rules: 'tag' });
    expect(tag.config.teams).toEqual([0, 0, 1, 1]);
    expect(tag.config.controls).toEqual([0, 0, 1, 1]);
    expect(controllerCount(tag)).toBe(2);
  });

  it('free-for-all: knocked-out ponies sit out and the last one standing wins the round', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, FOUR.slice(0, 3));
    const w = createWorld(ctx);
    toFight(ctx, w);
    // Fighters spread across the stage.
    expect(new Set(w.fighters.map((f) => f.x)).size).toBe(3);
    w.fighters[1]!.hp = 1;
    w.fighters[1]!.koFlag = true;
    w.fighters[1]!.hp = 0;
    for (let i = 0; i < 5; i++) step(ctx, w, [0, 0, 0]);
    expect(w.phase).toBe(PHASE.FIGHT); // two ponies still standing
    w.fighters[2]!.hp = 0;
    w.fighters[2]!.koFlag = true;
    step(ctx, w, [0, 0, 0]);
    expect(w.phase).toBe(PHASE.KO);
    expect(w.roundWinner).toBe(0);
  });

  it('teams: no friendly fire, and the match is deterministic with four mashers', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, FOUR, 'ponyville', 9, { rules: 'teams' });
    const run = () => {
      const w = createWorld(ctx);
      for (const ins of mashInputs(7, 3000, 4)) step(ctx, w, ins);
      return w;
    };
    const a = run();
    const b = run();
    expect(worldChecksum(a)).toBe(worldChecksum(b));
    // Teammates never damage each other: any damage dealt was to the other team.
    for (const f of a.fighters) if (f.lastHitBy >= 0) expect(a.fighters[f.lastHitBy]!.team).not.toBe(f.team);
  });

  it('tag: one pony per team on screen, Interact+Special tags the partner in', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, FOUR, 'ponyville', 3, { rules: 'tag' });
    const w = createWorld(ctx);
    expect(w.fighters.map((f) => f.benched)).toEqual([false, true, false, true]);
    toFight(ctx, w);
    const point = w.fighters[0]!;
    point.hp = 300;
    const x = point.x;
    step(ctx, w, [IN_INTERACT | IN_SPECIAL, 0]);
    expect(point.benched).toBe(true);
    expect(w.fighters[1]!.benched).toBe(false);
    expect(w.fighters[1]!.x).toBe(x);
    expect(w.fighters[1]!.invuln).toBeGreaterThan(0);
    // The benched pony recovers some of its lost health, but not all of it.
    for (let i = 0; i < 2000; i++) step(ctx, w, [0, 0]);
    expect(point.hp).toBeGreaterThan(300);
    expect(point.hp).toBeLessThan(ctx.chars[0]!.stats.maxHp);
    // Cooldown: tagging straight back out is refused.
    step(ctx, w, [0, 0]);
    w.fighters[1]!.tagCooldown = 10;
    step(ctx, w, [IN_INTERACT | IN_SPECIAL, 0]);
    expect(w.fighters[1]!.benched).toBe(false);
  });

  it('tag: a K.O.ed point pony is replaced; the round ends only when the whole team is down', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, FOUR, 'ponyville', 3, { rules: 'tag' });
    const w = createWorld(ctx);
    toFight(ctx, w);
    const victim = w.fighters[2]!;
    victim.hp = 0;
    victim.koFlag = true;
    victim.state = CS.KO;
    victim.stateFrame = 0;
    for (let i = 0; i < TAG_KO_DELAY + 5; i++) step(ctx, w, [0, 0]);
    expect(w.phase).toBe(PHASE.FIGHT);
    expect(victim.benched).toBe(true);
    expect(w.fighters[3]!.benched).toBe(false);
    const last = w.fighters[3]!;
    last.hp = 0;
    last.koFlag = true;
    step(ctx, w, [0, 0]);
    expect(w.phase).toBe(PHASE.KO);
    expect(w.roundWinner).toBe(0);
  });

  it('CPU tag teams play a full match to the end', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, FOUR, 'ponyville', 5, { rules: 'tag', roundsToWin: 1 });
    const d = new LocalDriver(ctx, [{ kind: 'cpu', difficulty: 8 }, { kind: 'cpu', difficulty: 8 }], 'T', null, 'test');
    let tags = 0;
    for (let i = 0; i < 60 * 60 * 6 && !d.finished(); i++) {
      const fr = d.tick([0, 0, 0, 0]);
      tags += fr.events.filter((e) => e.e.kind === 'tag').length;
    }
    expect(d.world.phase).toBe(PHASE.MATCH_END);
    expect(tags).toBeGreaterThan(0);
  });
});
