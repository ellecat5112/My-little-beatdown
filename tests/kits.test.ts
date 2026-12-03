import { describe, expect, it } from 'vitest';
import { IN_DOWN, IN_HEAVY, IN_LIGHT, IN_MEDIUM, IN_RIGHT, IN_SPECIAL } from '../src/engine/core/input';
import { createWorld, step } from '../src/engine/sim/simulate';
import { CS, MOVE_BASE, PHASE, type MatchContext, type WorldState } from '../src/engine/sim/types';
import { loadRegistry, makeCtx } from './helpers';

const PX = 256;

async function match(p1: string, p2 = 'applejack') {
  const reg = await loadRegistry();
  const ctx = makeCtx(reg, [p1, p2], 'training_grid');
  const w = createWorld(ctx);
  for (let i = 0; i < 95; i++) step(ctx, w, [0, 0]);
  expect(w.phase).toBe(PHASE.FIGHT);
  return { ctx, w };
}

const stateName = (ctx: MatchContext, w: WorldState, slot: number) => {
  const f = w.fighters[slot]!;
  return f.state >= MOVE_BASE ? ctx.chars[slot]!.states[f.state - MOVE_BASE]!.name : `core:${f.state}`;
};

/** Feed P1 a sequence of inputs (one per frame), then `idle` empty frames. */
function play(ctx: MatchContext, w: WorldState, seq: number[], idle = 0): void {
  for (const i of seq) step(ctx, w, [i, 0]);
  for (let k = 0; k < idle; k++) step(ctx, w, [0, 0]);
}

const QCF = (btn: number) => [IN_DOWN, IN_DOWN | IN_RIGHT, IN_RIGHT | btn];

describe('Twilight', () => {
  it('Entrance Exam grabs inside the red box and plays the Spike cutscene', async () => {
    const { ctx, w } = await match('twilight');
    const [tw, aj] = w.fighters as [typeof w.fighters[0], typeof w.fighters[0]];
    tw.res[0] = 3000;
    tw.awakened = 600;
    aj.x = tw.x + 70 * PX;
    const hp = aj.hp;
    play(ctx, w, QCF(IN_SPECIAL));
    expect(stateName(ctx, w, 0)).toBe('tw_spike');
    const frame = ctx.chars[0]!.anims[tw.anim]!.frames[0]!;
    expect(frame.telegraph.length).toBe(1);
    // Super freeze, then the startup with the red box, then the grab.
    let grabbed = false;
    for (let i = 0; i < 80 && !grabbed; i++) {
      step(ctx, w, [0, 0]);
      grabbed = stateName(ctx, w, 0) === 'tw_spike_cine';
    }
    expect(grabbed).toBe(true);
    expect(aj.state).toBe(CS.THROWN);
    const x = aj.x;
    // Held in place through the cutscene, untouched until the dragon lands.
    for (let i = 0; i < 150; i++) step(ctx, w, [0, 0]);
    expect(aj.state).toBe(CS.THROWN);
    expect(aj.x).toBe(x);
    expect(aj.hp).toBe(hp);
    for (let i = 0; i < 60; i++) step(ctx, w, [0, 0]);
    expect(aj.state).not.toBe(CS.THROWN);
    expect(hp - aj.hp).toBeGreaterThan(250);
  });

  it('Entrance Exam whiffs when the opponent is out of range', async () => {
    const { ctx, w } = await match('twilight');
    const [tw, aj] = w.fighters;
    tw!.res[0] = 3000;
    tw!.awakened = 600;
    aj!.x = tw!.x + 170 * PX;
    play(ctx, w, QCF(IN_SPECIAL), 80);
    expect(w.fighters.some((f) => f.state === CS.THROWN)).toBe(false);
  });

  it('without Awakening, 236S is the Supermassive Friendship Blast (multi-hit beam)', async () => {
    const { ctx, w } = await match('twilight');
    const [tw, aj] = w.fighters;
    tw!.res[0] = 3000;
    aj!.x = tw!.x + 150 * PX;
    const hp = aj!.hp;
    play(ctx, w, QCF(IN_SPECIAL));
    expect(stateName(ctx, w, 0)).toBe('tw_blast');
    let hits = 0;
    for (let i = 0; i < 120; i++) {
      step(ctx, w, [0, 0]);
      hits = Math.max(hits, aj!.comboHits);
    }
    expect(hits).toBe(6);
    expect(hp - aj!.hp).toBeGreaterThan(200);
  });

  it('5M, M, H is a target combo (Spark Flare > Page Turner > Final Exam)', async () => {
    const { ctx, w } = await match('twilight');
    const [tw, aj] = w.fighters;
    aj!.x = tw!.x + 40 * PX;
    const seen: string[] = [];
    const press = (btn: number) => {
      for (let i = 0; i < 14; i++) {
        step(ctx, w, [i < 2 ? btn : 0, 0]);
        const n = stateName(ctx, w, 0);
        if (!seen.includes(n)) seen.push(n);
      }
    };
    press(IN_MEDIUM);
    press(IN_MEDIUM);
    press(IN_HEAVY);
    play(ctx, w, [], 40);
    expect(seen).toEqual(expect.arrayContaining(['5M', 'tw_5MM', 'tw_5MMH']));
    // From neutral, M is the plain Spark Flare, never the follow-up.
    play(ctx, w, [], 60);
    play(ctx, w, [IN_MEDIUM]);
    expect(stateName(ctx, w, 0)).toBe('5M');
    play(ctx, w, [IN_LIGHT], 30);
  });
});
