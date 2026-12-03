/**
 * Fixed-point helpers for the deterministic simulation.
 *
 * Positions and velocities are stored in "subpixels": 1 pixel = 256 units
 * (24.8 fixed point). Multipliers are stored as integers in permille
 * (1000 = 1.0x, 1080 = 1.08x). No floating-point value ever enters the
 * simulation state; floats from JSON are converted once at load time with
 * `toFP`, which is itself deterministic because every peer loads identical data.
 */

export const FP_SHIFT = 8;
export const FP_ONE = 1 << FP_SHIFT; // 256 subpixels per pixel

/** Convert a pixel value from data files into fixed point (load time only). */
export function toFP(px: number): number {
  return Math.round(px * FP_ONE) | 0;
}

/** Fixed point to integer pixel (floor), for rendering. */
export function fpToPx(v: number): number {
  return v >> FP_SHIFT;
}

/** Integer division truncating toward zero. */
export function idiv(a: number, b: number): number {
  return Math.trunc(a / b);
}

/** v * permille / 1000, truncated toward zero. */
export function mulPermille(v: number, permille: number): number {
  return Math.trunc((v * permille) / 1000);
}

/** Combine two permille multipliers. */
export function combinePermille(a: number, b: number): number {
  return Math.trunc((a * b) / 1000);
}

export function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function sign(v: number): number {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

/** Move `v` toward zero by `amount` (friction), never crossing zero. */
export function approachZero(v: number, amount: number): number {
  if (v > 0) return v > amount ? v - amount : 0;
  if (v < 0) return v < -amount ? v + amount : 0;
  return 0;
}

/** Convert a 0..1 or percent-ish float from data into permille (load time only). */
export function toPermille(mult: number): number {
  return Math.round(mult * 1000) | 0;
}
