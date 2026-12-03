import { describe, expect, it } from 'vitest';
import { createWorld, step, worldChecksum } from '../src/engine/sim/simulate';
import { RollbackSession } from '../src/engine/net/rollback';
import { SimulatedLink } from '../src/engine/net/transport';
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
      const ctxA = makeCtx(reg, ['ember', 'zephyr']);
      const ctxB = makeCtx(reg, ['ember', 'zephyr']);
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
      const ref = makeCtx(reg, ['ember', 'zephyr']);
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
    const ctx = makeCtx(reg, ['tidecaller', 'boulder'], 'ember_foundry', 777);
    const w = createWorld(ctx);
    const rec = new ReplayRecorder({ mode: 'versus', characters: ['tidecaller', 'boulder'], palettes: ['default', 'default'], stage: 'ember_foundry', config: ctx.config, simAddons: '' }, '0.1.0');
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
