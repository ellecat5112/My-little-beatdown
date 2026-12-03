/**
 * Simple data-driven CPU opponent. Reads the world state (like a player
 * watching the screen) and produces a 16-bit input word per frame. It reads
 * the character's own command list, so new characters (and addon fighters)
 * get special moves and supers with no extra AI code.
 *
 * Uses its own seeded PRNG so a CPU match is reproducible; its outputs are
 * recorded into replays like any other player's inputs.
 */
import { IN_AWAKEN, IN_DOWN, IN_INTERACT, IN_LEFT, IN_RIGHT, IN_SPECIAL, IN_UP } from '../core/input';
import { fpToPx } from '../core/fixed';
import { Prng } from '../core/prng';
import { canAwaken } from '../sim/fighter';
import { isTag, nextPartner } from '../sim/tag';
import { CS, GUARD, MOVE_BASE, MOVE_KIND, PHASE, type CCommand, type FighterState, type MatchContext, type WorldState } from '../sim/types';
import { isActionable, isBlockState, isHitState, nearestOpponent } from '../sim/world';

/** Relative numpad -> absolute direction bits given facing. */
function dirBits(numpad: number, facing: number): number {
  const fwd = facing >= 0 ? IN_RIGHT : IN_LEFT;
  const back = facing >= 0 ? IN_LEFT : IN_RIGHT;
  let v = 0;
  if (numpad === 1 || numpad === 4 || numpad === 7) v |= back;
  if (numpad === 3 || numpad === 6 || numpad === 9) v |= fwd;
  if (numpad <= 3) v |= IN_DOWN;
  if (numpad >= 7) v |= IN_UP;
  return v;
}

export class CpuController {
  private rng: Prng;
  private plan: number[] = [];
  private wait = 0;
  private blockHold = 0;
  private blockDir = 4;

  /** difficulty 1 (sleepy) .. 8 (sharp). */
  constructor(public slot: number, public difficulty: number, seed: number) {
    this.rng = new Prng(seed ^ (slot * 0x9e3779b1));
  }

  private chance(pct: number): boolean {
    return this.rng.int(100) < pct;
  }

  /** Expand a command into a frame-by-frame input plan. */
  private planCommand(cmd: CCommand, facing: number): number[] {
    const out: number[] = [];
    if (cmd.charge) {
      const d = cmd.charge.dir === 'back' ? 4 : 2;
      for (let i = 0; i < cmd.charge.frames + 2; i++) out.push(dirBits(d, facing));
    }
    for (const m of cmd.motion) {
      const n = m < 0 ? 5 : m;
      out.push(dirBits(n, facing), dirBits(n, facing));
    }
    const last = cmd.motion.length ? Math.abs(cmd.motion[cmd.motion.length - 1]!) : cmd.held || 5;
    if (cmd.buttons) out.push(dirBits(last, facing) | cmd.buttons, dirBits(last, facing) | cmd.buttons);
    return out;
  }

  private pick(ctx: MatchContext, f: FighterState, filter: (c: CCommand) => boolean): CCommand | null {
    const c = ctx.chars[f.slot]!;
    const list = c.commands.filter((cmd) => {
      if (!filter(cmd) || cmd.air !== !f.grounded) return false;
      if (cmd.requiresAwakening && f.awakened === 0) return false;
      const st = c.states[cmd.state - MOVE_BASE];
      if (st && st.costRes >= 0 && (f.res[st.costRes] ?? 0) < st.costAmount) return false;
      return true;
    });
    if (!list.length) return null;
    return list[this.rng.int(list.length)]!;
  }

  update(ctx: MatchContext, w: WorldState): number {
    const f = w.fighters[this.slot]!;
    if (w.phase !== PHASE.FIGHT) {
      this.plan = [];
      return 0;
    }
    const o = nearestOpponent(w, f);
    if (!o) return 0;
    if (this.plan.length) return this.plan.shift()!;

    const dist = Math.abs(fpToPx(o.x) - fpToPx(f.x));
    const facing = fpToPx(o.x) >= fpToPx(f.x) ? 1 : -1;
    const d = Math.max(1, Math.min(8, this.difficulty));

    // Blocking: react to an opponent's attack after a reaction delay.
    const oAttacking = o.state >= MOVE_BASE;
    const oState = oAttacking ? ctx.chars[o.slot]!.states[o.state - MOVE_BASE] : null;
    if (this.blockHold > 0) {
      this.blockHold--;
      return dirBits(this.blockDir, facing);
    }
    if (isBlockState(f.state)) return dirBits(this.blockDir, facing);
    if (oAttacking && dist < 110 && (isActionable(f) || f.state === CS.WALK_B) && this.chance(10 + d * 10)) {
      const low = oState?.hits.some((h) => h.guard === GUARD.low) ?? false;
      const overhead = oState?.hits.some((h) => h.guard === GUARD.overhead) ?? false;
      const read = this.chance(30 + d * 8);
      this.blockDir = low && read ? 1 : overhead && read ? 4 : this.chance(50) ? 1 : 4;
      this.blockHold = 8 + this.rng.int(10);
      return dirBits(this.blockDir, facing);
    }

    if (isHitState(f.state) || !isActionable(f)) {
      // Mash a light button on wake-up at high difficulty (reversal attempt).
      if (f.state === CS.WAKEUP && d >= 6 && this.chance(20)) {
        const rev = this.pick(ctx, f, (c) => ctx.chars[f.slot]!.states[c.state - MOVE_BASE]?.invulnStart === 0);
        if (rev) this.plan = this.planCommand(rev, facing);
      }
      return 0;
    }

    if (this.wait > 0) {
      this.wait--;
      return dist > 90 ? dirBits(6, facing) : 0;
    }

    // Tag out when hurt and a fresher partner is waiting.
    if (isTag(ctx) && f.tagCooldown === 0 && f.hp * 100 < ctx.chars[f.slot]!.stats.maxHp * 35 && this.chance(2 + d)) {
      const p = nextPartner(w, f);
      if (p && p.hp > f.hp) return IN_INTERACT | IN_SPECIAL;
    }

    // Awakening when it is available and the CPU is losing.
    if (canAwaken(ctx, f) && d >= 3 && f.hp < o.hp && this.chance(20)) {
      this.plan = [IN_AWAKEN, IN_AWAKEN];
      return 0;
    }

    // Anti-air
    if (!o.grounded && dist < 70 && this.chance(15 + d * 8)) {
      const aa = this.pick(ctx, f, (c) => {
        const st = ctx.chars[f.slot]!.states[c.state - MOVE_BASE];
        return !!st && (st.invulnStart >= 0 || st.hits.some((h) => !!h.launch)) && st.kind !== MOVE_KIND.super;
      });
      if (aa) {
        this.plan = this.planCommand(aa, facing);
        return this.plan.shift() ?? 0;
      }
    }

    // Close range: normals, specials, throws, supers.
    if (dist < 60) {
      const roll = this.rng.int(100);
      let cmd: CCommand | null = null;
      if (roll < 8 + d * 3) cmd = this.pick(ctx, f, (c) => c.state >= 0 && ctx.chars[f.slot]!.states[c.state - MOVE_BASE]?.kind === MOVE_KIND.super);
      if (!cmd && roll < 30 + d * 4) cmd = this.pick(ctx, f, (c) => ctx.chars[f.slot]!.states[c.state - MOVE_BASE]?.kind === MOVE_KIND.special);
      if (!cmd && roll < 40) cmd = this.pick(ctx, f, (c) => ctx.chars[f.slot]!.states[c.state - MOVE_BASE]?.kind === MOVE_KIND.throw);
      if (!cmd) cmd = this.pick(ctx, f, (c) => ctx.chars[f.slot]!.states[c.state - MOVE_BASE]?.kind === MOVE_KIND.normal);
      if (cmd) {
        this.plan = this.planCommand(cmd, facing);
        this.wait = Math.max(0, 24 - d * 3) + this.rng.int(10);
        return this.plan.shift() ?? 0;
      }
    }

    // Mid range: projectiles or approach.
    if (dist >= 60 && dist < 200 && this.chance(4 + d)) {
      const proj = this.pick(ctx, f, (c) => {
        const st = ctx.chars[f.slot]!.states[c.state - MOVE_BASE];
        return !!st && st.kind === MOVE_KIND.special && ctx.chars[f.slot]!.anims[st.anim]!.frames.some((fr) => fr.spawn >= 0);
      });
      if (proj) {
        this.plan = this.planCommand(proj, facing);
        this.wait = 20;
        return this.plan.shift() ?? 0;
      }
    }
    if (dist > 80 && this.chance(3)) {
      // Dash in (double-tap forward).
      const fw = dirBits(6, facing);
      this.plan = [fw, 0, fw, fw];
      return this.plan.shift()!;
    }
    if (dist > 50 && dist < 140 && this.chance(2 + Math.floor(d / 2))) {
      // Jump in with an air normal near the peak.
      const air = ctx.chars[f.slot]!.commands.filter((c) => c.air && !c.directional && ctx.chars[f.slot]!.states[c.state - MOVE_BASE]?.kind === MOVE_KIND.normal);
      const btn = air.length ? air[this.rng.int(air.length)]!.buttons : 0;
      this.plan = [dirBits(9, facing), dirBits(9, facing), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, btn, btn];
      return this.plan.shift()!;
    }
    if (dist > 55) return dirBits(6, facing);
    if (this.chance(3)) return dirBits(4, facing);
    return 0;
  }
}

/** The fighter a controller is driving right now (its on-screen tag member, or its own fighter). */
export function controlledSlot(ctx: MatchContext, w: WorldState, controller: number): number {
  let first = -1;
  for (const f of w.fighters) {
    if ((ctx.config.controls[f.slot] ?? f.slot) !== controller) continue;
    if (!f.benched) return f.slot;
    if (first < 0) first = f.slot;
  }
  return first < 0 ? controller : first;
}

/** Training-dummy stance inputs (stand / crouch / jump). */
export function dummyStanceInput(stance: number, w: WorldState, slot: number): number {
  void w;
  void slot;
  if (stance === 1) return IN_DOWN;
  if (stance === 2) return IN_UP;
  return 0;
}
