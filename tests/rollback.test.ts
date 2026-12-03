import { describe, expect, it } from 'vitest';
import { createWorld, step, worldChecksum } from '../src/engine/sim/simulate';
import { RollbackSession } from '../src/engine/net/rollback';
import { SimulatedLink, simulatedMesh } from '../src/engine/net/transport';
import { ReplayPlayer, ReplayRecorder, decodeRle, encodeRle } from '../src/engine/net/replay';
import { loadRegistry, makeCtx, mashInputs } from './helpers';

describe('rollback netcode', () => {
  for (const profile of [
    { delayMs: 0, jitterMs: 0, lossPercent: 0 },
    { delayMs: 50, jitterMs: 20, lossPercent: 0 },
    { delayMs: 90, jitterMs: 40, lossPercent: 15 },
  ]) {
    it(`two peers converge with ${profile.delayMs}ms / ${profile.lossPercent}% loss`, async () => {
      const reg = await loadRegistry();
      let now = 0;
      const link = new SimulatedLink(profile, () => now);
      const ctxA = makeCtx(reg, ['twilight', 'dash']);
      const ctxB = makeCtx(reg, ['twilight', 'dash']);
      const a = new RollbackSession(ctxA, createWorld(ctxA), 0, link.endpoint(0), 2, undefined, () => now);
      const b = new RollbackSession(ctxB, createWorld(ctxB), 1, link.endpoint(1), 2, undefined, () => now);
      const log: number[][] = [];
      a.onConfirmed = (f, inputs) => {
        expect(f).toBe(log.length + 1);
        log.push(inputs);
      };
      const ins = mashInputs(42, 4000, 2);
      let ia = 0;
      let ib = 0;
      for (let tick = 0; tick < 2400; tick++) {
        now += 1000 / 60;
        if (a.advance(ins[ia]![0]!)) ia++;
        if (b.advance(ins[ib]![1]!)) ib++;
      }
      // Let in-flight packets land, then both run to the same frame.
      const target = Math.min(a.world.frame, b.world.frame) + 30;
      let guard = 0;
      while ((a.world.frame < target || b.world.frame < target) && guard++ < 5000) {
        now += 1000 / 60;
        if (a.world.frame < target) a.advance(0);
        if (b.world.frame < target) b.advance(0);
      }
      for (let k = 0; k < 40; k++) {
        now += 200;
        if (a.world.frame < target + 15) a.advance(0);
        if (b.world.frame < target + 15) b.advance(0);
      }
      expect(a.stats.desyncFrame).toBe(-1);
      expect(b.stats.desyncFrame).toBe(-1);
      expect(a.stats.checksumsCompared + b.stats.checksumsCompared).toBeGreaterThan(10);
      if (profile.delayMs > 30) expect(a.stats.totalRollbacks + b.stats.totalRollbacks).toBeGreaterThan(0);
      // The confirmed timeline equals a straight offline run of the confirmed inputs.
      const ref = makeCtx(reg, ['twilight', 'dash']);
      const w = createWorld(ref);
      const end = Math.min(a.confirmedFrame, b.confirmedFrame, a.world.frame, b.world.frame);
      for (let f = 1; f <= end; f++) step(ref, w, log[f - 1]!);
      expect(a.world.frame).toBe(b.world.frame);
      if (a.world.frame === end) expect(worldChecksum(a.world)).toBe(worldChecksum(w));
    });
  }
});

describe('replays', () => {
  it('RLE round-trips', () => {
    const v = [0, 0, 0, 5, 5, 1023, 0, 0];
    expect(decodeRle(encodeRle(v))).toEqual(v);
  });

  it('replays a match bit-for-bit', async () => {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, ['trixie', 'applejack'], 'ponyville', 777);
    const w = createWorld(ctx);
    const rec = new ReplayRecorder({ mode: 'versus', characters: ['trixie', 'applejack'], palettes: ['default', 'default'], stage: 'ponyville', config: ctx.config, simAddons: '' }, '0.1.0');
    for (const inp of mashInputs(5, 3000, 2)) {
      rec.record(inp);
      step(ctx, w, inp);
    }
    const file = rec.finish(worldChecksum(w).toString(16));
    const json = JSON.parse(JSON.stringify(file));
    const player = new ReplayPlayer(json);
    const ctx2 = makeCtx(reg, json.meta.characters, json.meta.stage, json.meta.config.seed);
    const w2 = createWorld(ctx2);
    while (!player.done) step(ctx2, w2, player.next());
    expect(worldChecksum(w2).toString(16)).toBe(file.finalChecksum);
  });
});

describe('rollback mesh (3-4 player rings)', () => {
  for (const [n, rules, profile] of [
    [3, 'ffa', { delayMs: 40, jitterMs: 15, lossPercent: 5 }],
    [4, 'teams', { delayMs: 70, jitterMs: 30, lossPercent: 10 }],
  ] as const) {
    it(`${n} peers (${rules}) converge on identical worlds with ${profile.delayMs}ms / ${profile.lossPercent}% loss`, async () => {
      const reg = await loadRegistry();
      let now = 0;
      const meshes = simulatedMesh(n, profile, () => now);
      const chars = ['twilight', 'dash', 'pinkie', 'applejack'].slice(0, n);
      const sessions = meshes.map((t, i) => {
        const ctx = makeCtx(reg, chars, 'ponyville', 77, { rules });
        return new RollbackSession(ctx, createWorld(ctx), i, t, 2, undefined, () => now);
      });
      const confirmed: number[][][] = sessions.map(() => []);
      sessions.forEach((s, i) => (s.onConfirmed = (_f, inputs) => confirmed[i]!.push(inputs)));
      const ins = mashInputs(99, 5000, n);
      const cursor = new Array(n).fill(0);
      for (let tick = 0; tick < 1800; tick++) {
        now += 1000 / 60;
        sessions.forEach((s, i) => {
          if (s.advance(ins[cursor[i]]![i]!)) cursor[i]++;
        });
      }
      const target = Math.max(...sessions.map((s) => s.world.frame)) + 20;
      for (let guard = 0; guard < 5000 && sessions.some((s) => s.world.frame < target || s.confirmedFrame < target); guard++) {
        now += 1000 / 60;
        for (const s of sessions) (s.world.frame < target ? s.advance(0) : s.pump());
      }
      for (const s of sessions) {
        expect(s.stats.desyncFrame).toBe(-1);
        expect(s.stats.checksumsCompared).toBeGreaterThan(10);
        expect(s.world.frame).toBe(target);
      }
      const sums = sessions.map((s) => worldChecksum(s.world));
      expect(new Set(sums).size).toBe(1);
      // Every peer confirmed the same input history.
      const len = Math.min(...confirmed.map((c) => c.length));
      expect(len).toBeGreaterThan(1000);
      for (let i = 1; i < n; i++) expect(confirmed[i]!.slice(0, len)).toEqual(confirmed[0]!.slice(0, len));
    });
  }

  it('tag teams online: two controllers drive four fighters', async () => {
    const reg = await loadRegistry();
    let now = 0;
    const link = new SimulatedLink({ delayMs: 30, jitterMs: 5, lossPercent: 2 }, () => now);
    const mk = (i: 0 | 1) => {
      const ctx = makeCtx(reg, ['twilight', 'dash', 'pinkie', 'applejack'], 'ponyville', 5, { rules: 'tag' });
      return new RollbackSession(ctx, createWorld(ctx), i, link.endpoint(i), 2, undefined, () => now);
    };
    const a = mk(0);
    const b = mk(1);
    expect(a.playerCount).toBe(2);
    const ins = mashInputs(5, 3000, 2);
    let ia = 0;
    let ib = 0;
    for (let t = 0; t < 1500; t++) {
      now += 1000 / 60;
      if (a.advance(ins[ia]![0]!)) ia++;
      if (b.advance(ins[ib]![1]!)) ib++;
    }
    expect(a.stats.desyncFrame).toBe(-1);
    expect(b.stats.desyncFrame).toBe(-1);
    expect(a.stats.checksumsCompared).toBeGreaterThan(10);
  });
});
