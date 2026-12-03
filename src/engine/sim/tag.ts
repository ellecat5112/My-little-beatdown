/**
 * Tag rules: each team has one fighter on screen and the rest wait on the
 * bench. Interact + Special together (a chord) swaps in the next healthy
 * partner, who arrives where the point fighter stood with a little
 * invulnerability. Benched fighters slowly recover part of the damage they
 * took (their "red" HP). When the point fighter is K.O.'d, the next partner
 * jumps in automatically; a team loses the round when every member is down.
 */
import { IN_INTERACT, IN_SPECIAL } from '../core/input';
import { bufAt, bufHeld, bufPressed, packButtons } from './commands';
import { setState } from './fighter';
import { CS, type FighterState, type MatchContext, type WorldState } from './types';
import { emit } from './world';

export const TAG_COOLDOWN = 180;
export const TAG_INVULN = 20;
/** Frames a K.O.'d point fighter lies down before the partner jumps in. */
export const TAG_KO_DELAY = 45;
/** Benched fighters recover 1 HP every this many frames, up to their red HP. */
const REGEN_EVERY = 3;

const CHORD = packButtons(IN_INTERACT | IN_SPECIAL);

export function isTag(ctx: MatchContext): boolean {
  return ctx.config.rules === 'tag';
}

/** Point fighter for a team at the start of a round: its lowest slot. */
export function benchForRound(ctx: MatchContext, w: WorldState): void {
  const seen = new Set<number>();
  for (const f of w.fighters) {
    f.benched = isTag(ctx) && seen.has(f.team);
    f.tagCooldown = 0;
    f.redHp = 0;
    seen.add(f.team);
  }
}

/** Interact + Special held together, at least one of them pressed this frame. */
export function wantsTag(f: FighterState): boolean {
  const e = bufAt(f, 0);
  return (bufHeld(e) & CHORD) === CHORD && (bufPressed(e) & CHORD) !== 0;
}

/** Next healthy benched teammate after `f` (slot order, wrapping). */
export function nextPartner(w: WorldState, f: FighterState): FighterState | null {
  const n = w.fighters.length;
  for (let k = 1; k < n; k++) {
    const p = w.fighters[(f.slot + k) % n]!;
    if (p.team === f.team && p.benched && !p.koFlag && p.hp > 0) return p;
  }
  return null;
}

function swapIn(ctx: MatchContext, w: WorldState, out: FighterState, inn: FighterState, invuln: number): void {
  inn.benched = false;
  inn.x = out.x;
  inn.y = 0;
  inn.vx = 0;
  inn.vy = 0;
  inn.grounded = true;
  inn.facing = out.facing;
  inn.hitstun = 0;
  inn.blockstun = 0;
  inn.hitstop = 0;
  inn.invuln = Math.max(inn.invuln, invuln);
  inn.tagCooldown = TAG_COOLDOWN;
  inn.throwBy = -1;
  inn.redHp = 0;
  setState(ctx, w, inn, CS.IDLE);
  out.benched = true;
  out.vx = 0;
  out.vy = 0;
  // Bench recovery: half of the missing health can come back.
  const max = ctx.chars[out.slot]!.stats.maxHp;
  out.redHp = out.koFlag ? 0 : out.hp + ((max - out.hp) >> 1);
  emit(w, 'vfx', 'sparkle', inn.slot, inn.x, inn.y - (20 << 8));
  emit(w, 'sfx', 'whoosh', inn.slot, inn.x, inn.y);
  emit(w, 'tag', out.koFlag ? 'ko' : 'in', inn.slot, inn.x, inn.y, out.slot);
}

/** Neutral-state tag attempt by the point fighter. Returns true when it happened. */
export function tryTag(ctx: MatchContext, w: WorldState, f: FighterState): boolean {
  if (!isTag(ctx) || f.tagCooldown > 0 || !wantsTag(f)) return false;
  const p = nextPartner(w, f);
  if (!p) return false;
  swapIn(ctx, w, f, p, TAG_INVULN);
  return true;
}

/** Per-frame tag upkeep: cooldowns, bench regen, automatic tag-in after a K.O. */
export function updateTag(ctx: MatchContext, w: WorldState): void {
  if (!isTag(ctx)) return;
  for (const f of w.fighters) {
    if (f.tagCooldown > 0) f.tagCooldown--;
    if (f.benched && !f.koFlag && f.hp < f.redHp && w.frame % REGEN_EVERY === 0) f.hp++;
  }
  for (const f of w.fighters) {
    if (f.benched || !f.koFlag || f.state !== CS.KO || f.stateFrame < TAG_KO_DELAY) continue;
    const p = nextPartner(w, f);
    if (p) swapIn(ctx, w, f, p, 60);
  }
}
