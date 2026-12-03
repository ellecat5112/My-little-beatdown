import { describe, expect, it } from 'vitest';
import { CpuController } from '../src/engine/ai/cpu';
import { HookRegistry } from '../src/engine/addons/hooks';
import { EconomyManager } from '../src/engine/economy/economy';
import { ProfileStore } from '../src/engine/economy/profile';
import { GameModeController, MatchStatsTracker } from '../src/engine/modes/gameModeController';
import { LocalDriver, NetTestDriver, ReplayDriver, worldHex } from '../src/engine/modes/matchDriver';
import { PHASE } from '../src/engine/sim/types';
import { loadRegistry, makeCtx } from './helpers';

describe('match drivers', () => {
  it('CPU vs CPU match finishes and its replay re-simulates bit-exactly', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, ['twilight', 'applejack'], 'ponyville', 777, { roundSeconds: 20 });
    const meta = { mode: 'versus', characters: ['twilight', 'applejack'], palettes: [], stage: 'ponyville', config: ctx.config, simAddons: '' };
    const d = new LocalDriver(ctx, [{ kind: 'cpu', difficulty: 6 }, { kind: 'cpu', difficulty: 3 }], 'CPU VS CPU', meta, '0.1.0');
    let guard = 0;
    while (!d.finished() && guard++ < 60 * 200) d.tick([0, 0]);
    expect(d.finished()).toBe(true);
    expect(d.world.phase).toBe(PHASE.MATCH_END);
    const replay = d.replay()!;
    expect(replay.finalChecksum).toBe(worldHex(d.world));

    const r = new ReplayDriver(makeCtx(reg, ['twilight', 'applejack'], 'ponyville', 777, { roundSeconds: 20 }), replay);
    while (!r.finished()) r.tick();
    expect(r.verified).toBe(true);
    expect(worldHex(r.world)).toBe(replay.finalChecksum);
  });

  it('CPU inputs are reproducible for the same seed', async () => {
    const reg = await loadRegistry();
    const run = () => {
      const ctx = makeCtx(reg, ['dash', 'twilight'], 'ponyville', 4242);
      const d = new LocalDriver(ctx, [{ kind: 'cpu', difficulty: 8 }, { kind: 'cpu', difficulty: 8 }], 'x', null, '0.1.0');
      for (let i = 0; i < 900; i++) d.tick([0, 0]);
      return worldHex(d.world);
    };
    expect(run()).toBe(run());
  });

  it('CPU actually fights (deals damage within 20 seconds)', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, ['twilight', 'dash'], 'training_grid', 99);
    const d = new LocalDriver(ctx, [{ kind: 'cpu', difficulty: 7 }, { kind: 'cpu', difficulty: 7 }], 'x', null, '0.1.0');
    for (let i = 0; i < 60 * 20 && !d.finished(); i++) d.tick([0, 0]);
    const lost = d.world.fighters.map((f, i) => ctx.chars[i]!.stats.maxHp - f.hp);
    expect(lost.some((x) => x > 0) || d.world.round > 1).toBe(true);
    expect(new CpuController(0, 5, 1)).toBeTruthy();
  });

  it('training driver: save/load state restores the exact world', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, ['twilight', 'dash']);
    const d = new LocalDriver(ctx, [{ kind: 'local', device: 0 }, { kind: 'dummy' }], 'TRAINING', null, '0.1.0', undefined, true);
    for (let i = 0; i < 120; i++) d.tick([0, 0]);
    d.saveState();
    const saved = worldHex(d.world);
    for (let i = 0; i < 60; i++) d.tick([i % 2 ? 8 : 16, 0]);
    expect(worldHex(d.world)).not.toBe(saved);
    expect(d.loadState()).toBe(true);
    expect(worldHex(d.world)).toBe(saved);
  });

  it('net test driver keeps both peers in sync under latency', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, ['twilight', 'trixie']);
    let now = 0;
    const realNow = performance.now.bind(performance);
    // Drive the simulated link with virtual time.
    (performance as { now: () => number }).now = () => now;
    try {
      const d = new NetTestDriver(ctx, { delayMs: 60, jitterMs: 15, lossPercent: 5 }, 2, { kind: 'cpu', difficulty: 6 }, 'NET', null, '0.1.0');
      for (let i = 0; i < 1200; i++) {
        now += 1000 / 60;
        d.tick([i % 37 < 10 ? 8 : i % 53 === 0 ? 16 : 0, 0]);
      }
      expect(d.a.stats.desyncFrame).toBe(-1);
      expect(d.b.stats.desyncFrame).toBe(-1);
      expect(d.a.stats.checksumsCompared).toBeGreaterThan(5);
      expect(d.a.stats.totalRollbacks).toBeGreaterThan(0);
    } finally {
      (performance as { now: () => number }).now = realNow;
    }
  });
});

describe('GameModeController', () => {
  const setup = async () => {
    const reg = await loadRegistry();
    const store = new ProfileStore(null, 250);
    const hooks = new HookRegistry();
    const eco = new EconomyManager(store, reg, hooks);
    return { reg, eco, modes: new GameModeController(reg, eco) };
  };
  const win = { winnerTeam: 0, summary: { perfectRounds: 0, maxCombo: 3, finishedWithAwakening: false, awakenings: 0, transitions: 0 } };
  const lose = { ...win, winnerTeam: 1 };

  it('arcade: callout -> match per stage, retry on loss, clear reward at the end', async () => {
    const { reg, eco, modes } = await setup();
    const ladder = [...reg.arcadeLadders.values()][0]!;
    let step = modes.startArcade(ladder.id, 'twilight', 'default');
    const before = eco.balance;
    for (let i = 0; i < ladder.stages.length; i++) {
      if (step.kind === 'dialogue') step = modes.next()!;
      expect(step.kind).toBe('match');
      if (step.kind !== 'match') return;
      expect(step.request.setup.characters[1]).toBe(ladder.stages[i]!.opponent);
      if (i === 1) {
        const res = modes.reportMatch(lose);
        expect(res.kind === 'results' && !res.won).toBe(true);
        step = modes.retry();
        expect(step.kind).toBe('match');
      }
      const res = modes.reportMatch(win);
      expect(res.kind).toBe('results');
      step = modes.next()!;
    }
    expect(step.kind).toBe('done');
    expect(eco.profile.arcade[ladder.id]?.clears).toBe(1);
    expect(eco.balance).toBeGreaterThan(before);
  });

  it('arcade final stage carries the opponentAwakened modifier', async () => {
    const { reg, modes } = await setup();
    const ladder = [...reg.arcadeLadders.values()][0]!;
    modes.startArcade(ladder.id, 'dash', 'default');
    const last = ladder.stages.length - 1;
    for (let i = 0; i < last; i++) {
      modes.reportMatch(win);
      modes.next();
    }
    const req = modes.request!;
    expect(req.modifiers?.awakened).toEqual([1]);
  });

  it('story: beats -> fight -> reward -> after beats; branches unlock', async () => {
    const { eco, modes } = await setup();
    expect(modes.storyAvailable()).toEqual(['ch1']);
    let step = modes.startStory('ch1');
    expect(step.kind).toBe('dialogue');
    step = modes.next()!;
    expect(step.kind).toBe('match');
    const res = modes.reportMatch(win);
    expect(res.kind === 'results' && res.won).toBe(true);
    step = modes.next()!;
    expect(step.kind).toBe('dialogue');
    step = modes.next()!;
    expect(step.kind).toBe('done');
    expect(eco.profile.story.completed).toContain('ch1');
    expect(modes.storyAvailable()).toEqual(expect.arrayContaining(['ch1', 'ch2a', 'ch2b']));
    // ch2b rewards a character unlock.
    expect(eco.isCharacterUnlocked('lightningdust')).toBe(false);
    modes.startStory('ch2b');
    modes.next();
    modes.reportMatch(win);
    expect(eco.isCharacterUnlocked('lightningdust')).toBe(true);
  });

  it('versus pays out; CPU-only matches do not', async () => {
    const { eco, modes } = await setup();
    const base = { characters: ['twilight', 'dash'] as [string, string], palettes: ['default', 'default'] as [string, string], stage: 'ponyville', roundsToWin: 2, roundSeconds: 99, competitive: false, seed: 1 };
    modes.startVersus({ ...base, sources: [{ kind: 'local', device: 0 }, { kind: 'cpu', difficulty: 3 }] });
    const b0 = eco.balance;
    const r1 = modes.reportMatch(win);
    expect(r1.kind === 'results' && r1.total > 0).toBe(true);
    expect(eco.balance).toBeGreaterThan(b0);
    modes.startVersus({ ...base, sources: [{ kind: 'cpu', difficulty: 3 }, { kind: 'cpu', difficulty: 3 }] });
    const b1 = eco.balance;
    const r2 = modes.reportMatch(lose);
    expect(r2.kind === 'results' && r2.title).toBe('P2 WINS');
    expect(eco.balance).toBe(b1);
  });

  it('stats tracker counts perfect rounds and awakenings from events', () => {
    const t = new MatchStatsTracker();
    t.feed({ frame: 1, kind: 'awaken', id: 'start', entity: 0, x: 0, y: 0, param: 0 });
    t.feed({ frame: 2, kind: 'transition', id: 'start', entity: 1, x: 0, y: 0, param: 0 });
    expect(t.awakenings[0]).toBe(1);
    expect(t.transitions).toBe(1);
  });
});
