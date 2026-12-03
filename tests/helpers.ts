import { readFileSync } from 'fs';
import { join } from 'path';
import { ContentRegistry, loadCoreContent } from '../src/engine/data/registry';
import { createMatchContext } from '../src/engine/modes/matchFactory';
import { HookRegistry } from '../src/engine/addons/hooks';
import type { MatchContext, MatchRules } from '../src/engine/sim/types';

export const ROOT = join(__dirname, '..');

export const fsFetch = async (url: string): Promise<unknown> => {
  const rel = url.replace(/^\.?\//, '');
  return JSON.parse(readFileSync(join(ROOT, 'public', rel), 'utf8'));
};

export async function loadRegistry(): Promise<ContentRegistry> {
  const reg = new ContentRegistry();
  await loadCoreContent(reg, fsFetch);
  return reg;
}

export function makeCtx(reg: ContentRegistry, chars: string[], stage = 'ponyville', seed = 1234, extra: Partial<{ roundSeconds: number; competitive: boolean; rules: MatchRules; roundsToWin: number }> = {}): MatchContext {
  return createMatchContext(reg, new HookRegistry(), {
    characters: chars,
    stage,
    seed,
    roundsToWin: extra.roundsToWin ?? 2,
    roundSeconds: extra.roundSeconds ?? 99,
    competitive: extra.competitive ?? false,
    rules: extra.rules,
  });
}

/** Deterministic pseudo-random "button masher" input stream. */
export function mashInputs(seed: number, frames: number, players: number): number[][] {
  let s = seed >>> 0 || 1;
  const rnd = () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s;
  };
  const out: number[][] = [];
  let held = new Array(players).fill(0);
  for (let f = 0; f < frames; f++) {
    held = held.map((h) => (rnd() % 6 === 0 ? rnd() & 0x3ff : h));
    out.push([...held]);
  }
  return out;
}
