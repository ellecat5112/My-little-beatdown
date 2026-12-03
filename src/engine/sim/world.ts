/** Shared simulation helpers: state lookup, effective stats, event emission. */
import { fpToPx } from '../core/fixed';
import {
  CS, MOVE_BASE, type CAnim, type CBox, type CFrame, type CState, type CStats, type CompiledCharacter,
  type FighterState, type MatchContext, type WorldState,
} from './types';

export const JUGGLE_LIMIT = 8;
export const MAX_SEPARATION = 336 << 8; // px * 256: fighters must stay on one screen
export const COMBO_SCALE_STEP = 100;
export const COMBO_SCALE_MIN = 300;

export function charOf(ctx: MatchContext, f: FighterState): CompiledCharacter {
  return ctx.chars[f.slot]!;
}

export function stats(ctx: MatchContext, f: FighterState): CStats {
  const c = ctx.chars[f.slot]!;
  return f.awakened !== 0 && c.awakening ? c.awakening.stats : c.stats;
}

export function moveDef(ctx: MatchContext, f: FighterState): CState | null {
  return f.state >= MOVE_BASE ? ctx.chars[f.slot]!.states[f.state - MOVE_BASE] ?? null : null;
}

export function animOf(ctx: MatchContext, f: FighterState): CAnim {
  return ctx.chars[f.slot]!.anims[f.anim]!;
}

export function frameOf(ctx: MatchContext, f: FighterState): CFrame {
  const a = animOf(ctx, f);
  return a.frames[Math.min(f.animFrame, a.frames.length - 1)]!;
}

export function emit(w: WorldState, kind: string, id: string, entity: number, x: number, y: number, param = 0): void {
  w.events.push({ frame: w.frame, kind, id, entity, x: fpToPx(x), y: fpToPx(y), param });
}

/** Mark a fighter as knocked out (once) and tell presentation about it. */
export function knockOut(w: WorldState, f: FighterState): void {
  if (f.koFlag) return;
  f.koFlag = true;
  emit(w, 'elim', 'ko', f.slot, f.x, f.y, f.lastHitBy);
}

export function isAirborne(f: FighterState): boolean {
  return !f.grounded;
}

/** Can act freely (used for frame-advantage readouts and AI). */
export function isActionable(f: FighterState): boolean {
  return (
    f.state === CS.IDLE || f.state === CS.WALK_F || f.state === CS.WALK_B || f.state === CS.CROUCH ||
    (f.state === CS.JUMP && f.hitstun === 0)
  );
}

export function isHitState(state: number): boolean {
  return (
    state === CS.HIT_STAND || state === CS.HIT_CROUCH || state === CS.HIT_AIR || state === CS.GROUND_BOUNCE ||
    state === CS.WALL_BOUNCE || state === CS.KNOCKDOWN || state === CS.THROWN || state === CS.TRANSITION
  );
}

export function isBlockState(state: number): boolean {
  return state === CS.BLOCK_STAND || state === CS.BLOCK_CROUCH || state === CS.BLOCK_AIR;
}

/** World-space box for a fighter-relative box (handles facing). */
export function worldBox(f: { x: number; y: number; facing: number }, b: CBox): CBox {
  const x = f.facing > 0 ? f.x + b.x : f.x - b.x - b.w;
  return { x, y: f.y + b.y, w: b.w, h: b.h };
}

export function overlap(a: CBox, b: CBox): boolean {
  return a.w > 0 && b.w > 0 && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Fighters on screen (everyone except benched tag partners). */
export function onStage(w: WorldState): FighterState[] {
  return w.fighters.filter((f) => !f.benched);
}

export function opponentsOf(w: WorldState, f: FighterState): FighterState[] {
  return w.fighters.filter((o) => o.team !== f.team && !o.benched);
}

export function nearestOpponent(w: WorldState, f: FighterState): FighterState | null {
  let best: FighterState | null = null;
  let bestD = Infinity;
  for (const o of w.fighters) {
    if (o.team === f.team || o.koFlag || o.benched) continue;
    const d = Math.abs(o.x - f.x);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  if (!best) for (const o of w.fighters) if (o.team !== f.team && !o.benched) return o;
  return best;
}

export function setAnim(ctx: MatchContext, f: FighterState, anim: number): void {
  f.anim = anim;
  f.animFrame = 0;
  f.animTick = 0;
  f.animTime = 0;
}

export function stageHalfWidth(ctx: MatchContext, w: WorldState): number {
  return ctx.stage.layouts[w.stage.layout]!.halfWidth;
}
