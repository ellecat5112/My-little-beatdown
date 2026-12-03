/**
 * Fighter state machine: universal core states (walk, jump, dash, block,
 * hitstun, knockdown, ...) plus data-driven move states from character JSON.
 * Pure integer logic: (ctx, world, input) -> mutated world. No floats, no clocks.
 */
import { approachZero, mulPermille } from '../core/fixed';
import { IN_AWAKEN, IN_LIGHT, IN_MEDIUM, isBack, isDown, isForward, isUp } from '../core/input';
import {
  bufAt, bufDir, bufHeld, bufPressed, consumePress, currentDir, matchCommand, packButtons, parseCommandInput,
} from './commands';
import { cancelLevelOf } from '../data/characterLoader';
import { tryInteract } from './stage';
import { tryTag } from './tag';
import {
  CANCEL_BIT, CS, MOVE_BASE, MOVE_KIND, POSTURE, type CCommand, type CState, type FighterState, type MatchContext,
  type WorldState,
} from './types';
import { animOf, charOf, emit, frameOf, moveDef, nearestOpponent, setAnim, stageHalfWidth, stats } from './world';

const ALL_LEVELS = CANCEL_BIT.normal | CANCEL_BIT.command | CANCEL_BIT.special | CANCEL_BIT.super | CANCEL_BIT.awakening;

function coreCommand(input: string, state: number): CCommand {
  const p = parseCommandInput(input);
  return { name: input, motion: p.motion, charge: null, held: 0, buttons: 0, air: false, state, priority: 0, requiresAwakening: false, directional: true, chainOnly: false };
}
const DASH_CMD = coreCommand('66', CS.DASH);
const BACKDASH_CMD = coreCommand('44', CS.BACKDASH);

// ------------------------------------------------------------- transitions

export function setState(ctx: MatchContext, w: WorldState, f: FighterState, state: number): void {
  const c = charOf(ctx, f);
  f.state = state;
  f.stateFrame = 0;
  f.landed = 0;
  for (let i = 0; i < f.hitMask.length; i++) f.hitMask[i] = 0;
  if (state >= MOVE_BASE) {
    const sd = c.states[state - MOVE_BASE]!;
    setAnim(ctx, f, sd.anim);
    f.armor = sd.armorHits;
    if (sd.costRes >= 0) f.res[sd.costRes] = Math.max(0, f.res[sd.costRes]! - sd.costAmount);
    if (sd.superFreeze > 0) {
      w.superFreeze = sd.superFreeze;
      w.superFreezeOwner = f.slot;
      emit(w, 'vfx', 'superflash', f.slot, f.x, f.y - (16 << 8), sd.superFreeze);
      emit(w, 'sfx', 'super', f.slot, f.x, f.y);
    }
    if (sd.kind === MOVE_KIND.special || sd.kind === MOVE_KIND.super) emit(w, 'sfx', 'special_start', f.slot, f.x, f.y);
  } else {
    setAnim(ctx, f, c.coreAnims[state]!);
    f.armor = 0;
  }
  enterFrame(ctx, w, f);
}

/** Effects applied when an animation frame begins (velocity, spawns, sounds). */
function enterFrame(ctx: MatchContext, w: WorldState, f: FighterState): void {
  const fr = frameOf(ctx, f);
  if (fr.velocity) {
    f.vx = fr.velocity[0] * f.facing;
    if (fr.velocity[1] !== 0) {
      f.vy = -fr.velocity[1];
      if (f.vy < 0) f.grounded = false;
    }
  }
  if (fr.spawn >= 0) spawnProjectile(ctx, w, f, fr.spawn);
  if (fr.sfx) emit(w, 'sfx', fr.sfx, f.slot, f.x, f.y);
  if (fr.vfx) emit(w, 'vfx', fr.vfx, f.slot, f.x, f.y, f.facing);
}

function spawnProjectile(ctx: MatchContext, w: WorldState, f: FighterState, def: number): void {
  const p = charOf(ctx, f).projectiles[def]!;
  w.projectiles.push({
    id: w.nextId++,
    owner: f.slot,
    def,
    x: f.x + p.spawnX * f.facing,
    y: f.y + p.spawnY,
    vx: p.vx * f.facing,
    vy: -p.vy,
    life: p.life,
    durability: p.durability,
    hitMask: 0,
    animTick: 0,
    facing: f.facing,
    dead: false,
  });
  emit(w, 'sfx', 'projectile', f.slot, f.x, f.y);
}

/** Advance the current animation one tick. */
function advanceAnim(ctx: MatchContext, w: WorldState, f: FighterState): void {
  const a = animOf(ctx, f);
  f.animTime++;
  f.animTick++;
  const fr = a.frames[f.animFrame]!;
  if (f.animTick >= fr.ticks) {
    f.animTick = 0;
    f.animFrame++;
    if (f.animFrame >= a.frames.length) {
      if (a.loop) f.animFrame = Math.min(a.loopFrom, a.frames.length - 1);
      else {
        f.animFrame = a.frames.length - 1;
        f.animTick = a.frames[f.animFrame]!.ticks - 1;
        return;
      }
    }
    enterFrame(ctx, w, f);
  }
}

export function faceOpponent(w: WorldState, f: FighterState): void {
  const o = nearestOpponent(w, f);
  if (!o) return;
  if (o.x > f.x) f.facing = 1;
  else if (o.x < f.x) f.facing = -1;
}

function resetCombo(f: FighterState): void {
  f.comboHits = 0;
  f.comboDamage = 0;
  f.comboScale = 1000;
  f.juggle = 0;
  f.groundBounced = false;
  f.wallBounced = false;
  f.pendingBounce = 0;
  f.pendingKnockdown = 0;
}

// ---------------------------------------------------------------- awakening

export function canAwaken(ctx: MatchContext, f: FighterState): boolean {
  const aw = charOf(ctx, f).awakening;
  if (!aw || f.awakeningUsed || f.awakened !== 0) return false;
  if (aw.triggerType === 'lowHp') return f.hp * 100 <= stats(ctx, f).maxHp * aw.triggerAmount;
  return f.res[aw.triggerRes]! >= aw.triggerAmount;
}

export function activateAwakening(ctx: MatchContext, w: WorldState, f: FighterState): void {
  const aw = charOf(ctx, f).awakening!;
  if (aw.triggerType === 'meter') f.res[aw.triggerRes] = f.res[aw.triggerRes]! - aw.triggerAmount;
  else if (aw.triggerType === 'stacks') f.res[aw.triggerRes] = 0;
  f.awakened = aw.duration > 0 ? aw.duration : -1;
  f.awakeningUsed = true;
  f.invuln = Math.max(f.invuln, aw.invuln);
  w.superFreeze = aw.superFreeze;
  w.superFreezeOwner = f.slot;
  emit(w, 'awaken', 'start', f.slot, f.x, f.y - (16 << 8), aw.superFreeze);
  emit(w, 'vfx', 'shockwave', f.slot, f.x, f.y - (16 << 8));
  emit(w, 'sfx', 'awakening', f.slot, f.x, f.y);
  for (const h of ctx.hooks.onAwaken) h({ fighter: f, world: w });
  setState(ctx, w, f, f.grounded ? CS.IDLE : CS.JUMP);
}

function tryAwaken(ctx: MatchContext, w: WorldState, f: FighterState): boolean {
  const aw = charOf(ctx, f).awakening;
  if (!aw || aw.triggerType === 'lowHp') return false;
  const bit = packButtons(IN_AWAKEN);
  for (let age = 0; age < 3; age++) {
    if (bufPressed(bufAt(f, age)) & bit) {
      if (!canAwaken(ctx, f)) return false;
      const idx = (f.bufHead - age + 128) % f.buf.length;
      f.buf[idx] = f.buf[idx]! & ~(bit << 4);
      activateAwakening(ctx, w, f);
      return true;
    }
  }
  return false;
}

// ----------------------------------------------------------------- commands

function canAfford(f: FighterState, sd: CState): boolean {
  return sd.costRes < 0 || f.res[sd.costRes]! >= sd.costAmount;
}

/**
 * Try every character command allowed in the current context.
 * `levels` = cancel bitmask permitted (ALL in neutral). `explicit` = extra
 * state indices allowed (chains / explicit cancels).
 */
function tryCommands(ctx: MatchContext, w: WorldState, f: FighterState, air: boolean, levels: number, explicit: number[], from: CState | null): boolean {
  const c = charOf(ctx, f);
  let broke: { cmd: CCommand; age: number } | null = null;
  for (const cmd of c.commands) {
    if (cmd.air !== air) continue;
    if (cmd.requiresAwakening && f.awakened === 0) continue;
    if (cmd.chainOnly && (!from || !explicit.includes(cmd.state))) continue;
    const sd = c.states[cmd.state - MOVE_BASE]!;
    if (from) {
      const lvl = cancelLevelOf(sd.kind);
      const ok = (levels & lvl) !== 0 || explicit.includes(cmd.state);
      if (!ok) continue;
      // A move can only cancel into itself through an explicit chain.
      if (cmd.state === f.state && !explicit.includes(cmd.state)) continue;
      // Cancel routing never goes "down" a level (special -> normal) unless chained.
      if (lvl < cancelLevelOf(from.kind) && !explicit.includes(cmd.state)) continue;
    }
    const age = matchCommand(f, cmd);
    if (age < 0) continue;
    if (!canAfford(f, sd)) {
      if (c.resources[sd.costRes]?.kind === 'meter') broke ??= { cmd, age };
      continue;
    }
    consumePress(f, cmd, age);
    let target = cmd.state;
    const aw = c.awakening;
    if (f.awakened !== 0 && aw) {
      const o = aw.stateOverride[target - MOVE_BASE]!;
      if (o >= 0) target = o;
    }
    if (from && from.kind !== MOVE_KIND.normal) emit(w, 'text', 'cancel', f.slot, f.x, f.y);
    setState(ctx, w, f, target);
    return true;
  }
  // The input was right but the meter is short: say so (once per press).
  if (broke) {
    consumePress(f, broke.cmd, broke.age);
    emit(w, 'text', 'nometer', f.slot, f.x, f.y);
    emit(w, 'sfx', 'nometer', f.slot, f.x, f.y);
  }
  return false;
}

// ------------------------------------------------------------------ helpers

function heldUpFrames(f: FighterState, n: number): boolean {
  for (let age = 0; age < n; age++) if (!isUp(bufDir(bufAt(f, age)))) return false;
  return true;
}

function freshUp(f: FighterState): boolean {
  return isUp(bufDir(bufAt(f, 0))) && !isUp(bufDir(bufAt(f, 1)));
}

function startJump(ctx: MatchContext, w: WorldState, f: FighterState, dir: number, scale = 1000): void {
  const st = stats(ctx, f);
  f.vx = isForward(dir) ? st.jumpVx * f.facing : isBack(dir) ? -st.jumpVx * f.facing : 0;
  f.vy = -mulPermille(st.jumpVy, scale);
  f.grounded = false;
  setState(ctx, w, f, CS.JUMP);
  emit(w, 'sfx', 'jump', f.slot, f.x, f.y);
  emit(w, 'vfx', 'dust', f.slot, f.x, f.y, f.facing);
}

function atWall(ctx: MatchContext, w: WorldState, f: FighterState): number {
  const half = stageHalfWidth(ctx, w) - (stats(ctx, f).pushWidth >> 1);
  if (f.x >= half - 256) return 1;
  if (f.x <= -half + 256) return -1;
  return 0;
}

/** True if the thrown fighter pressed the tech input (L+M) this frame. */
function techPressed(f: FighterState): boolean {
  const e = bufAt(f, 0);
  const want = packButtons(IN_LIGHT | IN_MEDIUM);
  return (bufPressed(e) & want) !== 0 && ((bufPressed(e) | bufHeld(e)) & want) === want;
}

// --------------------------------------------------------------- main update

export function updateFighter(ctx: MatchContext, w: WorldState, f: FighterState, canAct: boolean): void {
  if (f.hitstop > 0) {
    f.hitstop--;
    return;
  }
  if (f.invuln > 0) f.invuln--;
  if (f.throwInvuln > 0) f.throwInvuln--;
  if (f.hurtAge < 255) f.hurtAge++;

  const c = charOf(ctx, f);
  // Awakening timer
  if (f.awakened > 0) {
    f.awakened--;
    if (f.awakened === 0) emit(w, 'awaken', 'end', f.slot, f.x, f.y);
  }
  // Resources
  for (let i = 0; i < c.resources.length; i++) {
    const r = c.resources[i]!;
    let v = f.res[i]! + r.regen - r.decay;
    if (w.training.enabled && w.training.infiniteMeter && r.kind === 'meter') v = r.max;
    f.res[i] = v < 0 ? 0 : v > r.max ? r.max : v;
  }

  const st = stats(ctx, f);
  const dir = currentDir(f);

  // Low-HP Awakening triggers automatically.
  if (canAct && c.awakening?.triggerType === 'lowHp' && canAwaken(ctx, f) && !f.koFlag &&
      (f.state < MOVE_BASE ? f.state <= CS.LAND : true) && f.hitstun === 0 && f.blockstun === 0) {
    activateAwakening(ctx, w, f);
  }

  switch (f.state) {
    case CS.IDLE:
    case CS.WALK_F:
    case CS.WALK_B:
    case CS.CROUCH: {
      faceOpponent(w, f);
      if (!canAct) {
        f.vx = 0;
        if (f.state !== CS.IDLE) setState(ctx, w, f, CS.IDLE);
        break;
      }
      if (tryTag(ctx, w, f) || tryAwaken(ctx, w, f) || tryInteract(ctx, w, f) || tryCommands(ctx, w, f, false, ALL_LEVELS, [], null)) break;
      if (matchCommand(f, DASH_CMD) >= 0) {
        consumePress(f, DASH_CMD, 0);
        setState(ctx, w, f, CS.DASH);
        emit(w, 'sfx', 'dash', f.slot, f.x, f.y);
        emit(w, 'vfx', 'dust', f.slot, f.x, f.y, f.facing);
        break;
      }
      if (matchCommand(f, BACKDASH_CMD) >= 0) {
        consumePress(f, BACKDASH_CMD, 0);
        setState(ctx, w, f, CS.BACKDASH);
        f.invuln = Math.max(f.invuln, 5);
        f.throwInvuln = Math.max(f.throwInvuln, 8);
        emit(w, 'sfx', 'dash', f.slot, f.x, f.y);
        break;
      }
      if (isUp(dir)) {
        f.vx = 0;
        setState(ctx, w, f, CS.JUMP_SQUAT);
      } else if (isDown(dir)) {
        f.vx = 0;
        if (f.state !== CS.CROUCH) setState(ctx, w, f, CS.CROUCH);
      } else if (isForward(dir)) {
        f.vx = st.walk * f.facing;
        if (f.state !== CS.WALK_F) setState(ctx, w, f, CS.WALK_F);
      } else if (isBack(dir)) {
        f.vx = -st.backWalk * f.facing;
        if (f.state !== CS.WALK_B) setState(ctx, w, f, CS.WALK_B);
      } else {
        f.vx = 0;
        if (f.state !== CS.IDLE) setState(ctx, w, f, CS.IDLE);
      }
      break;
    }
    case CS.JUMP_SQUAT:
      f.vx = 0;
      if (f.stateFrame >= 3) startJump(ctx, w, f, dir);
      break;
    case CS.JUMP: {
      // Swap to the falling animation once descending.
      const fall = c.animIndex['fall'];
      if (f.vy > 0 && fall !== undefined && f.anim !== fall) setAnim(ctx, f, fall);
      if (!canAct) break;
      if (f.stateFrame < 3) break;
      if (tryAwaken(ctx, w, f) || tryCommands(ctx, w, f, true, ALL_LEVELS, [], null)) break;
      const wall = atWall(ctx, w, f);
      if (wall !== 0 && st.wallCling && f.vy > 0 && ((wall > 0 && dir !== 5 && isForward(dir) === (f.facing > 0)) || (wall < 0 && isForward(dir) === (f.facing < 0))) && !isUp(dir)) {
        f.vx = 0;
        f.vy = 0;
        f.timer = 60;
        setState(ctx, w, f, CS.WALL_CLING);
        break;
      }
      if (freshUp(f)) {
        if (wall !== 0 && st.wallJump) {
          f.facing = -wall;
          startJump(ctx, w, f, 6, 1000);
          f.vx = -wall * st.jumpVx * 2;
          emit(w, 'vfx', 'walljump', f.slot, f.x, f.y);
          break;
        }
        if (f.airJumps < st.airJumps) {
          f.airJumps++;
          startJump(ctx, w, f, dir, 900);
          break;
        }
      }
      if (f.airDashes < st.airDashes) {
        const fwd = matchCommand(f, DASH_CMD) >= 0;
        const back = !fwd && matchCommand(f, BACKDASH_CMD) >= 0;
        if (fwd || back) {
          consumePress(f, fwd ? DASH_CMD : BACKDASH_CMD, 0);
          f.airDashes++;
          f.vx = (fwd ? st.airDashSpeed : -st.airDashSpeed) * f.facing;
          f.vy = 0;
          setState(ctx, w, f, CS.AIRDASH);
          emit(w, 'sfx', 'dash', f.slot, f.x, f.y);
          break;
        }
      }
      if (st.flight && f.vy >= 0 && heldUpFrames(f, 8) && f.hoverFrames < st.flight.maxFrames &&
          (st.flight.fuelRes < 0 || f.res[st.flight.fuelRes]! > 0)) {
        f.vy = 0;
        setState(ctx, w, f, CS.HOVER);
        emit(w, 'sfx', 'hover', f.slot, f.x, f.y);
      }
      break;
    }
    case CS.AIRDASH:
      f.vy = 0;
      if (f.stateFrame >= 4 && canAct && tryCommands(ctx, w, f, true, ALL_LEVELS, [], null)) break;
      if (f.stateFrame >= st.airDashFrames) {
        f.vx = (f.vx * 2) / 3 | 0;
        setState(ctx, w, f, CS.JUMP);
      }
      break;
    case CS.HOVER: {
      const fl = st.flight;
      if (!fl) {
        setState(ctx, w, f, CS.JUMP);
        break;
      }
      if (canAct && tryCommands(ctx, w, f, true, ALL_LEVELS, [], null)) break;
      f.hoverFrames++;
      if (fl.fuelRes >= 0) f.res[fl.fuelRes] = Math.max(0, f.res[fl.fuelRes]! - fl.fuelPerFrame);
      f.vx = isForward(dir) ? fl.speed * f.facing : isBack(dir) ? -fl.speed * f.facing : 0;
      if (fl.mode === 'flight') f.vy = isUp(dir) ? -fl.speed : isDown(dir) ? fl.speed : 0;
      else f.vy = 64; // gentle hover descent (0.25 px/frame)
      const empty = (fl.fuelRes >= 0 && f.res[fl.fuelRes]! <= 0) || f.hoverFrames >= fl.maxFrames;
      if (empty || (fl.mode === 'hover' && isDown(dir))) setState(ctx, w, f, CS.JUMP);
      break;
    }
    case CS.WALL_CLING:
      f.vx = 0;
      f.vy = 0;
      if (f.timer > 0) f.timer--;
      if (freshUp(f)) {
        const wall = atWall(ctx, w, f) || f.facing;
        f.facing = -wall;
        startJump(ctx, w, f, 6);
        f.vx = -wall * st.jumpVx * 2;
        emit(w, 'vfx', 'walljump', f.slot, f.x, f.y);
      } else if (f.timer === 0 || isDown(dir)) {
        setState(ctx, w, f, CS.JUMP);
      }
      break;
    case CS.LAND:
      f.vx = 0;
      if (f.timer > 0) f.timer--;
      else setState(ctx, w, f, isDown(dir) ? CS.CROUCH : CS.IDLE);
      break;
    case CS.DASH:
      if (f.stateFrame < st.dashFrames) f.vx = st.dash * f.facing;
      if (f.stateFrame >= 4 && canAct) {
        if (tryCommands(ctx, w, f, false, ALL_LEVELS, [], null)) break;
        if (isUp(dir)) {
          setState(ctx, w, f, CS.JUMP_SQUAT);
          break;
        }
      }
      if (f.stateFrame >= st.dashFrames) {
        f.vx = approachZero(f.vx, 128);
        if (f.vx === 0 || f.stateFrame >= st.dashFrames + 6) setState(ctx, w, f, CS.IDLE);
      }
      break;
    case CS.BACKDASH:
      if (f.stateFrame < st.backdashFrames) f.vx = -st.backdash * f.facing;
      else {
        f.vx = 0;
        setState(ctx, w, f, CS.IDLE);
      }
      break;
    case CS.BLOCK_STAND:
    case CS.BLOCK_CROUCH:
    case CS.BLOCK_AIR:
      if (f.blockstun > 0) f.blockstun--;
      if (f.blockstun === 0) {
        f.throwInvuln = 5;
        if (f.state === CS.BLOCK_AIR) setState(ctx, w, f, CS.JUMP);
        else setState(ctx, w, f, isDown(dir) ? CS.CROUCH : CS.IDLE);
      }
      break;
    case CS.HIT_STAND:
    case CS.HIT_CROUCH:
      if (f.hitstun > 0) f.hitstun--;
      if (f.hitstun === 0) {
        resetCombo(f);
        f.throwInvuln = 5;
        setState(ctx, w, f, f.state === CS.HIT_CROUCH ? CS.CROUCH : CS.IDLE);
      }
      break;
    case CS.HIT_AIR:
    case CS.GROUND_BOUNCE:
    case CS.WALL_BOUNCE:
      if (f.hitstun > 0) f.hitstun--;
      if (f.hitstun === 0 && f.pendingKnockdown === 0 && f.pendingBounce === 0 && f.state === CS.HIT_AIR) {
        // Air recovery
        resetCombo(f);
        f.invuln = 6;
        setState(ctx, w, f, CS.JUMP);
        emit(w, 'vfx', 'recover', f.slot, f.x, f.y);
      }
      break;
    case CS.KNOCKDOWN:
      f.vx = approachZero(f.vx, 64);
      if (f.timer > 0) f.timer--;
      else if (!f.koFlag) {
        resetCombo(f);
        f.timer = 16;
        f.invuln = 18;
        setState(ctx, w, f, CS.WAKEUP);
      } else {
        // Out of the fight while the round goes on (FFA, teams, tag).
        resetCombo(f);
        setState(ctx, w, f, CS.KO);
      }
      break;
    case CS.WAKEUP:
      if (f.timer > 0) f.timer--;
      else setState(ctx, w, f, CS.IDLE);
      break;
    case CS.THROWN:
      if (f.throwTech > 0) {
        f.throwTech--;
        if (techPressed(f)) {
          const thrower = w.fighters[f.throwBy];
          emit(w, 'sfx', 'tech', f.slot, f.x, f.y);
          emit(w, 'text', 'tech', f.slot, f.x, f.y);
          for (const p of [f, thrower]) {
            if (!p) continue;
            p.timer = 18;
            p.vx = -p.facing * (3 << 8);
            setState(ctx, w, p, CS.THROW_TECH);
          }
          f.throwBy = -1;
        }
      }
      break;
    case CS.THROW_TECH:
      f.vx = approachZero(f.vx, 32);
      if (f.timer > 0) f.timer--;
      else setState(ctx, w, f, CS.IDLE);
      break;
    case CS.KO:
    case CS.WIN:
    case CS.TRANSITION:
      f.vx = f.grounded ? approachZero(f.vx, 64) : f.vx;
      break;
    default: {
      const sd = moveDef(ctx, f);
      if (!sd) {
        setState(ctx, w, f, CS.IDLE);
        break;
      }
      if (canAct && (f.landed === 1 || f.landed === 2 || (sd.whiffCancel && f.stateFrame > 2))) {
        const explicit = sd.chain.concat(sd.cancelStates);
        if (tryAwaken(ctx, w, f)) break;
        if (tryCommands(ctx, w, f, !f.grounded, sd.cancels, explicit, sd)) break;
        if (f.landed === 1 && sd.jumpCancel && freshUp(f)) {
          if (f.grounded) setState(ctx, w, f, CS.JUMP_SQUAT);
          else if (f.airJumps < st.airJumps) {
            f.airJumps++;
            startJump(ctx, w, f, dir, 900);
          }
          break;
        }
      }
      if (f.grounded && sd.physics !== 1) f.vx = approachZero(f.vx, sd.friction);
      const anim = animOf(ctx, f);
      if (!anim.loop && f.animTime >= anim.length - 1) {
        let next = sd.next;
        if (next === CS.JUMP && f.grounded) next = CS.IDLE;
        if ((next === CS.IDLE || next === CS.CROUCH) && !f.grounded) next = CS.JUMP;
        if (next === CS.IDLE || next === CS.CROUCH) f.vx = 0;
        setState(ctx, w, f, next);
      }
      break;
    }
  }

  // Advance the animation only when no new state was entered this frame
  // (setState resets stateFrame to 0 and shows the first tick).
  if (f.stateFrame > 0) advanceAnim(ctx, w, f);
  applyPhysics(ctx, w, f);
  f.stateFrame++;
}

// ------------------------------------------------------------------ physics

const NO_GRAVITY = new Set<number>([CS.AIRDASH, CS.HOVER, CS.WALL_CLING, CS.TRANSITION, CS.THROWN]);

export function applyPhysics(ctx: MatchContext, w: WorldState, f: FighterState): void {
  const st = stats(ctx, f);
  const sd = moveDef(ctx, f);
  if (!f.grounded && !NO_GRAVITY.has(f.state)) {
    const g = sd && sd.gravity >= 0 ? sd.gravity : st.gravity;
    f.vy += g;
    if (f.vy > st.maxFall) f.vy = st.maxFall;
  } else if (f.grounded) {
    if (f.state === CS.HIT_STAND || f.state === CS.HIT_CROUCH || f.state === CS.BLOCK_STAND || f.state === CS.BLOCK_CROUCH) {
      f.vx = approachZero(f.vx, 40);
    }
  }
  if (f.state === CS.THROWN || f.state === CS.TRANSITION) return;
  f.x += f.vx;
  f.y += f.vy;
  if (!f.grounded && f.y >= 0) {
    f.y = 0;
    land(ctx, w, f);
  } else if (f.grounded && f.y < 0) {
    f.grounded = false;
  }
}

function land(ctx: MatchContext, w: WorldState, f: FighterState): void {
  const prevVy = f.vy;
  f.vy = 0;
  f.grounded = true;
  f.airJumps = 0;
  f.airDashes = 0;
  f.hoverFrames = 0;
  switch (f.state) {
    case CS.JUMP:
    case CS.AIRDASH:
    case CS.HOVER:
    case CS.WALL_CLING:
    case CS.BLOCK_AIR:
      f.vx = 0;
      f.timer = 2;
      setState(ctx, w, f, CS.LAND);
      emit(w, 'sfx', 'land', f.slot, f.x, f.y);
      emit(w, 'vfx', 'dust', f.slot, f.x, f.y, 0);
      break;
    case CS.HIT_AIR:
    case CS.GROUND_BOUNCE:
    case CS.WALL_BOUNCE:
      if ((f.pendingBounce & 1) && !f.groundBounced) {
        f.groundBounced = true;
        f.pendingBounce &= ~1;
        f.grounded = false;
        f.vy = -Math.max(4 << 8, (prevVy * 3) >> 2);
        f.vx = f.vx >> 1;
        f.hitstun = Math.max(f.hitstun, 24);
        setState(ctx, w, f, CS.GROUND_BOUNCE);
        emit(w, 'vfx', 'bounce', f.slot, f.x, f.y);
        emit(w, 'sfx', 'bounce', f.slot, f.x, f.y);
        emit(w, 'shake', 'v', f.slot, f.x, f.y, 3);
      } else if (f.pendingKnockdown > 0 || f.state !== CS.HIT_AIR || f.koFlag) {
        f.timer = f.pendingKnockdown === 2 ? 50 : 26;
        f.vx = f.vx >> 1;
        f.hitstun = 0;
        setState(ctx, w, f, CS.KNOCKDOWN);
        emit(w, 'sfx', 'knockdown', f.slot, f.x, f.y);
        emit(w, 'vfx', 'dust', f.slot, f.x, f.y, 0);
        emit(w, 'shake', 'v', f.slot, f.x, f.y, 2);
      } else {
        f.hitstun = 0;
        f.timer = 3;
        resetCombo(f);
        setState(ctx, w, f, CS.LAND);
      }
      break;
    case CS.KO:
      f.vx = f.vx >> 1;
      emit(w, 'vfx', 'dust', f.slot, f.x, f.y, 0);
      break;
    default: {
      const sd = moveDef(ctx, f);
      if (sd && (sd.posture === POSTURE.air || sd.physics === 1)) {
        f.vx = 0;
        f.timer = 4;
        setState(ctx, w, f, sd.landing);
        emit(w, 'vfx', 'dust', f.slot, f.x, f.y, 0);
      } else if (sd) {
        f.vx = 0;
      }
    }
  }
}

/** Resets a fighter for a new round (positions are set by the caller). */
export function resetFighterForRound(ctx: MatchContext, w: WorldState, f: FighterState): void {
  const c = charOf(ctx, f);
  f.hp = c.stats.maxHp;
  f.res = c.resources.map((r) => r.start);
  f.vx = 0;
  f.vy = 0;
  f.y = 0;
  f.grounded = true;
  f.hitstun = 0;
  f.blockstun = 0;
  f.hitstop = 0;
  f.invuln = 0;
  f.throwInvuln = 0;
  f.awakened = 0;
  f.awakeningUsed = false;
  f.throwBy = -1;
  f.throwTimer = 0;
  f.throwTech = 0;
  f.koFlag = false;
  f.counter = 0;
  f.lastHitBy = -1;
  resetCombo(f);
  setState(ctx, w, f, CS.IDLE);
}
