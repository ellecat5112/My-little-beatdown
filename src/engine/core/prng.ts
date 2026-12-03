/**
 * Deterministic seeded PRNG (mulberry32 variant). The 32-bit state lives in
 * the world snapshot so rollback restores it exactly. Uses only 32-bit
 * integer operations (Math.imul, >>>), which are bit-identical on every
 * JavaScript engine.
 */

export interface RngHolder {
  rng: number;
}

/** Advance the generator stored in `holder` and return a uint32. */
export function nextU32(holder: RngHolder): number {
  let t = (holder.rng = (holder.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Integer in [0, n). */
export function randInt(holder: RngHolder, n: number): number {
  if (n <= 1) return 0;
  return nextU32(holder) % n;
}

/** True with probability permille/1000. */
export function chancePermille(holder: RngHolder, permille: number): boolean {
  return randInt(holder, 1000) < permille;
}

/** Hash a string into a 32-bit seed (FNV-1a). */
export function seedFromString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

/** Standalone generator for non-simulation systems (AI, menus, replays). */
export class Prng implements RngHolder {
  rng: number;
  constructor(seed: number) {
    this.rng = seed | 0;
  }
  next(): number {
    return nextU32(this);
  }
  int(n: number): number {
    return randInt(this, n);
  }
  chance(permille: number): boolean {
    return chancePermille(this, permille);
  }
}
