import { describe, expect, it } from 'vitest';
import { IN_DOWN, IN_HEAVY, IN_LEFT, IN_LIGHT, IN_MEDIUM, IN_RIGHT, IN_SPECIAL } from '../src/engine/core/input';
import { createWorld, step } from '../src/engine/sim/simulate';
import { CS, MOVE_BASE, MOVE_KIND, PHASE, type MatchContext, type WorldState } from '../src/engine/sim/types';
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

describe('personal target combos', () => {
  const ROSTER = ['twilight', 'applejack', 'dash', 'fluttershy', 'pinkie', 'rarity', 'spike', 'derpy'];

  it.each(ROSTER)('%s: every target combo route connects', async (id) => {
    const reg = await loadRegistry();
    const probe = makeCtx(reg, [id, 'applejack'], 'training_grid').chars[0]!;
    const finals = probe.commands.filter((k) => k.chainOnly && !probe.commands.some((n) => n.chainOnly && probe.states[k.state - MOVE_BASE]!.chain.includes(n.state)));
    expect(finals.length).toBeGreaterThan(0);
    for (const fin of finals) {
      // Walk back to the starting move.
      const route = [fin];
      for (let guard = 0; guard < 6; guard++) {
        const head = route[0]!;
        const from = probe.states.find((s) => s.chain.includes(head.state));
        const cmd = from && probe.commands.find((k) => k.state === from.index && (k.chainOnly || !route.includes(k)));
        if (!cmd) break;
        route.unshift(cmd);
        if (!cmd.chainOnly) break;
      }
      expect(route[0]!.chainOnly).toBe(false);
      const { ctx, w } = await match(id);
      const [me, them] = w.fighters;
      them!.x = me!.x + 34 * PX;
      const seen: number[] = [];
      for (const cmd of route) {
        const held = cmd.held === 2 ? IN_DOWN : 0;
        const btn = [IN_LIGHT, IN_MEDIUM, IN_HEAVY].find((b) => cmd.buttons & b) ?? IN_LIGHT;
        // Press, then wait for the hit (or the move to end).
        step(ctx, w, [held | btn, 0]);
        for (let i = 0; i < 40; i++) {
          if (!seen.includes(me!.state)) seen.push(me!.state);
          if (me!.landed === 1 && me!.state === cmd.state && me!.hitstop === 0) break;
          step(ctx, w, [held, 0]);
        }
      }
      expect(seen, `${id}: ${route.map((r) => r.name).join(' > ')}`).toContain(fin.state);
    }
  });
});

describe('supers on the S button', () => {
  const ROSTER = ['twilight', 'applejack', 'dash', 'fluttershy', 'pinkie', 'rarity', 'spike', 'derpy'];

  it.each(ROSTER)('%s: a plain S press fires the super with 1 bar, and says NEED MAGIC without', async (id) => {
    for (const meter of [1000, 0]) {
      const { ctx, w } = await match(id);
      const me = w.fighters[0]!;
      me.res[0] = meter;
      const texts: string[] = [];
      const kinds = new Set<number>();
      for (const input of [IN_SPECIAL, 0, 0, 0, 0, 0]) {
        step(ctx, w, [input, 0]);
        for (const e of w.events) if (e.kind === 'text' && e.entity === 0) texts.push(e.id);
        if (me.state >= MOVE_BASE) kinds.add(ctx.chars[0]!.states[me.state - MOVE_BASE]!.kind);
      }
      if (meter) {
        expect(kinds.has(MOVE_KIND.super), id).toBe(true);
        expect(me.res[0]).toBe(0);
      } else {
        expect(kinds.size, id).toBe(0);
        expect(texts.filter((t) => t === 'nometer')).toHaveLength(1);
      }
    }
  });

  it('the full motion still works and is preferred (236S)', async () => {
    const { ctx, w } = await match('twilight');
    w.fighters[0]!.res[0] = 1000;
    play(ctx, w, QCF(IN_SPECIAL));
    expect(stateName(ctx, w, 0)).toBe('tw_blast');
  });

  it('plain S in Awakening is Entrance Exam for Twilight', async () => {
    const { ctx, w } = await match('twilight');
    const tw = w.fighters[0]!;
    tw.res[0] = 3000;
    tw.awakened = 600;
    play(ctx, w, [IN_SPECIAL]);
    expect(stateName(ctx, w, 0)).toBe('tw_spike');
  });
});

describe('cinematic supers (Mane 6, Spike, Derpy)', () => {
  // [character, default super, awakened super, a distance inside both grab boxes (px)]
  const SUPERS: Array<[string, string, string, number]> = [
    ['applejack', 'aj_tree', 'aj_barrage', 90],
    ['rarity', 'ra_gown', 'ra_critique', 40],
    ['fluttershy', 'fs_bear', 'fs_horde', 120],
    ['pinkie', 'pp_balloons', 'pp_tank', 120],
    ['dash', 'rd_boom', 'rd_tornado', 150],
    ['spike', 'sp_scroll', 'sp_rampage', 120],
    ['derpy', 'dp_volcano', 'dp_muffin', 100],
  ];

  it('every cutscene hold in the move data matches the cutscene timeline', async () => {
    const { MANE_HOLDS: mane } = await import('../src/engine/render/cineMane');
    const { FRIEND_HOLDS } = await import('../src/engine/render/cineFriends');
    const MANE_HOLDS = { ...mane, ...FRIEND_HOLDS };
    const reg = await loadRegistry();
    for (const [id, a, b] of SUPERS) {
      const c = makeCtx(reg, [id, 'applejack'], 'training_grid').chars[0]!;
      for (const s of [a, b]) {
        const cine = c.states.find((x) => x.name === `${s}_cine`)!;
        expect(cine.cinematic, s).toBeTruthy();
        expect(cine.throwDef!.holdFrames, s).toBe(MANE_HOLDS[cine.cinematic!]);
      }
    }
  });

  it.each(SUPERS)('%s: the default super grabs, holds through the cutscene, then hurts', async (id, def, _aw, dist) => {
    for (const awakened of [false, true]) {
      const { ctx, w } = await match(id);
      const [me, them] = w.fighters as [typeof w.fighters[0], typeof w.fighters[0]];
      me.res[0] = 3000;
      if (awakened) me.awakened = 900;
      them.x = me.x + dist * PX;
      const hp = them.hp;
      play(ctx, w, QCF(IN_SPECIAL));
      expect(stateName(ctx, w, 0)).toBe(awakened ? _aw : def);
      let grabbed = false;
      for (let i = 0; i < 120 && !grabbed; i++) {
        step(ctx, w, [0, 0]);
        grabbed = stateName(ctx, w, 0).endsWith('_cine');
      }
      expect(grabbed, `${id} ${awakened ? 'awakened' : 'default'} grab`).toBe(true);
      const hold = ctx.chars[0]!.states[me.state - MOVE_BASE]!.throwDef!.holdFrames;
      for (let i = 0; i < hold - 10; i++) step(ctx, w, [0, 0]);
      expect(them.state).toBe(CS.THROWN);
      expect(them.hp).toBe(hp);
      for (let i = 0; i < 40; i++) step(ctx, w, [0, 0]);
      expect(them.state).not.toBe(CS.THROWN);
      expect(hp - them.hp, id).toBeGreaterThan(awakened ? 330 : 260);
    }
  });

  it('Spike grows in Greed Mode and Derpy mews when Locked In', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, ['spike', 'derpy'], 'training_grid');
    const [spike, derpy] = ctx.chars as [MatchContext['chars'][0], MatchContext['chars'][0]];
    expect(spike.awakening!.name).toBe('Greed Mode');
    expect(spike.awakening!.bodyScale![1]).toBeGreaterThan(1.2);
    expect(derpy.awakening!.name).toBe('Locked In');
    expect(derpy.awakening!.triggerType).toBe('meter');
    expect(derpy.awakening!.look!.text).toBe('*mewing*');
    const { CINEMATICS } = await import('../src/engine/render/cinematics');
    for (const n of ['spikeScroll', 'spikeDragon', 'derpyVolcano', 'derpyMuffin']) expect(CINEMATICS[n], n).toBeDefined();
  });

  it('Rarity struts into range for The Critique', async () => {
    const { ctx, w } = await match('rarity');
    const [me, them] = w.fighters as [typeof w.fighters[0], typeof w.fighters[0]];
    me.res[0] = 3000;
    me.awakened = 900;
    them.x = me.x + 70 * PX;
    play(ctx, w, QCF(IN_SPECIAL));
    let grabbed = false;
    for (let i = 0; i < 120 && !grabbed; i++) {
      step(ctx, w, [0, 0]);
      grabbed = stateName(ctx, w, 0) === 'ra_critique_cine';
    }
    expect(grabbed).toBe(true);
  });

  it('the supers miss outside their red box', async () => {
    const { ctx, w } = await match('applejack');
    const [me, them] = w.fighters;
    me!.res[0] = 3000;
    them!.x = me!.x + 260 * PX;
    play(ctx, w, QCF(IN_SPECIAL), 90);
    expect(w.fighters.some((f) => f.state === CS.THROWN)).toBe(false);
  });

  it('new specials come out', async () => {
    const cases: Array<[string, number[], string]> = [
      ['applejack', [IN_LEFT | IN_HEAVY], 'aj_backbuck'],
      ['fluttershy', QCF(IN_MEDIUM), 'fs_bunnies'],
      ['fluttershy', QCF(IN_HEAVY), 'fs_critters'],
      ['fluttershy', [IN_DOWN, IN_DOWN | IN_LEFT, IN_LEFT | IN_HEAVY], 'fs_hide'],
      ['pinkie', [IN_DOWN, IN_DOWN | IN_LEFT, IN_LEFT | IN_MEDIUM], 'pp_pop'],
      ['pinkie', [IN_DOWN, 0, IN_DOWN | IN_LIGHT], 'pp_decoy'],
      ['dash', QCF(IN_LIGHT), 'rd_machjab'],
    ];
    for (const [id, seq, want] of cases) {
      const { ctx, w } = await match(id);
      w.fighters[1]!.x = w.fighters[0]!.x + 120 * PX;
      play(ctx, w, seq);
      expect(stateName(ctx, w, 0), id).toBe(want);
    }
  });
});
