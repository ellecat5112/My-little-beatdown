/**
 * Hit detection & resolution: strikes, projectiles, throws, trades, armor,
 * guard points, counter/punish counters, damage scaling, type advantages,
 * hitstop, knockback/launch, ground/wall bounces, pushboxes and walls.
 */
import { mulPermille } from '../core/fixed';
import { isBack, isDown } from '../core/input';
import { chancePermille } from '../core/prng';
import { currentDir } from './commands';
import { setState } from './fighter';
import { NEUTRAL } from '../data/matchups';
import { startTransition } from './stage';
import {
  CS, GUARD, MOVE_KIND, POSTURE, type CBox, type CHit, type FighterState, type MatchContext, type WorldState,
} from './types';
import {
  COMBO_SCALE_MIN, COMBO_SCALE_STEP, JUGGLE_LIMIT, MAX_SEPARATION, charOf, emit, frameOf, isBlockState, isHitState,
  knockOut, moveDef, onStage, overlap, stageHalfWidth, stats, worldBox,
} from './world';

export interface PendingHit {
  src: 'fighter' | 'projectile' | 'hazard' | 'prop';
  attacker: number;
  defender: number;
  hit: CHit;
  x: number;
  y: number;
  /** Direction the defender is pushed (+1 right, -1 left). */
  dir: number;
  group: number;
  proj: number;
}

export function isInvulnerable(ctx: MatchContext, d: FighterState): boolean {
  if (d.invuln > 0 || d.state === CS.WAKEUP || d.state === CS.THROWN || d.state === CS.TRANSITION) return true;
  if (frameOf(ctx, d).invuln) return true;
  const sd = moveDef(ctx, d);
  return !!sd && sd.invulnStart >= 0 && d.stateFrame >= sd.invulnStart && d.stateFrame <= sd.invulnEnd;
}

function intersectCenter(a: CBox, b: CBox): [number, number] {
  const x0 = Math.max(a.x, b.x);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y0 = Math.max(a.y, b.y);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return [(x0 + x1) >> 1, (y0 + y1) >> 1];
}

/** Can `d` be struck right now (juggle limits, OTG rules, invulnerability)? */
export function canBeHit(ctx: MatchContext, d: FighterState, hit: CHit): boolean {
  if (d.koFlag && d.grounded && d.state === CS.KO) return false;
  if (isInvulnerable(ctx, d)) return false;
  if (d.state === CS.KNOCKDOWN && !hit.otg) return false;
  if (!d.grounded && isHitState(d.state) && d.juggle + hit.juggleCost > JUGGLE_LIMIT) return false;
  return true;
}

export function detectHits(ctx: MatchContext, w: WorldState, out: PendingHit[]): void {
  // Fighter strikes
  const fs = onStage(w);
  for (const a of fs) {
    if (a.hitstop > 0) continue;
    const sd = moveDef(ctx, a);
    if (!sd) continue;
    const fr = frameOf(ctx, a);
    if (fr.hit.length === 0) continue;
    const hit = sd.hits[fr.hitGroup] ?? sd.hits[0]!;
    const bit = 1 << fr.hitGroup;
    for (const d of fs) {
      if (d.team === a.team || (a.hitMask[d.slot]! & bit)) continue;
      if (!canBeHit(ctx, d, hit)) continue;
      const dfr = frameOf(ctx, d);
      let found: [number, number] | null = null;
      for (const hb of fr.hit) {
        const A = worldBox(a, hb);
        for (const hu of dfr.hurt) {
          const D = worldBox(d, hu);
          if (overlap(A, D)) {
            found = intersectCenter(A, D);
            break;
          }
        }
        if (found) break;
      }
      if (found) {
        out.push({ src: 'fighter', attacker: a.slot, defender: d.slot, hit, x: found[0], y: found[1], dir: a.facing, group: fr.hitGroup, proj: -1 });
      }
    }
  }

  // Projectile vs projectile clashes
  for (let i = 0; i < w.projectiles.length; i++) {
    const p = w.projectiles[i]!;
    if (p.dead) continue;
    const pa = projBox(ctx, w, i);
    for (let j = i + 1; j < w.projectiles.length; j++) {
      const q = w.projectiles[j]!;
      if (q.dead || w.fighters[q.owner]!.team === w.fighters[p.owner]!.team) continue;
      if (!overlap(pa, projBox(ctx, w, j))) continue;
      const m = Math.min(p.durability, q.durability);
      p.durability -= m;
      q.durability -= m;
      if (p.durability <= 0) p.dead = true;
      if (q.durability <= 0) q.dead = true;
      emit(w, 'vfx', 'clash', p.owner, (p.x + q.x) >> 1, (p.y + q.y) >> 1);
      emit(w, 'sfx', 'clash', p.owner, p.x, p.y);
      if (p.dead) break;
    }
  }

  // Projectiles vs fighters
  for (let i = 0; i < w.projectiles.length; i++) {
    const p = w.projectiles[i]!;
    if (p.dead) continue;
    const def = charOf(ctx, w.fighters[p.owner]!).projectiles[p.def]!;
    const pb = projBox(ctx, w, i);
    const ownerTeam = w.fighters[p.owner]!.team;
    for (const d of fs) {
      if (d.team === ownerTeam || (p.hitMask & (1 << d.slot))) continue;
      if (!canBeHit(ctx, d, def.hit)) continue;
      for (const hu of frameOf(ctx, d).hurt) {
        const D = worldBox(d, hu);
        if (overlap(pb, D)) {
          const c = intersectCenter(pb, D);
          out.push({ src: 'projectile', attacker: p.owner, defender: d.slot, hit: def.hit, x: c[0], y: c[1], dir: p.vx >= 0 ? 1 : -1, group: 0, proj: i });
          break;
        }
      }
    }
  }
}

export function projBox(ctx: MatchContext, w: WorldState, i: number): CBox {
  const p = w.projectiles[i]!;
  const def = charOf(ctx, w.fighters[p.owner]!).projectiles[p.def]!;
  return worldBox(p, def.hitbox);
}

function canBlock(ctx: MatchContext, w: WorldState, d: FighterState, h: PendingHit): boolean {
  const hit = h.hit;
  if (hit.guard === GUARD.unblockable) return false;
  const blockable =
    d.state === CS.IDLE || d.state === CS.WALK_B || d.state === CS.WALK_F || d.state === CS.CROUCH || d.state === CS.LAND ||
    d.state === CS.JUMP || isBlockState(d.state);
  if (!blockable) return false;
  if (!d.grounded && hit.airUnblockable) return false;

  // Training dummy guard override (slot 1 is the dummy).
  const t = w.training;
  if (t.enabled && d.slot === 1 && t.dummyBlock > 0) {
    let yes = false;
    if (t.dummyBlock === 1) yes = true;
    else if (t.dummyBlock === 2) yes = chancePermille(w, 500);
    else if (t.dummyBlock === 3) yes = d.hurtAge < 90 && d.comboHits === 0;
    if (yes) return true;
  }

  const dir = currentDir(d);
  if (!isBack(dir)) return false;
  if (!d.grounded) return true;
  const crouching = isDown(dir);
  if (hit.guard === GUARD.low && !crouching) return false;
  if ((hit.guard === GUARD.overhead || hit.guard === GUARD.high) && crouching) return false;
  return true;
}

function atWall(ctx: MatchContext, w: WorldState, f: FighterState): boolean {
  const half = stageHalfWidth(ctx, w) - (stats(ctx, f).pushWidth >> 1);
  return f.x >= half - 512 || f.x <= -half + 512;
}

function gainResource(ctx: MatchContext, f: FighterState, res: number, amount: number): void {
  if (res < 0 || amount <= 0) return;
  const r = charOf(ctx, f).resources[res]!;
  f.res[res] = Math.min(r.max, f.res[res]! + amount);
}

function gainOnEvent(ctx: MatchContext, f: FighterState, kind: 'hit' | 'block' | 'hurt'): void {
  const rs = charOf(ctx, f).resources;
  for (let i = 0; i < rs.length; i++) {
    const r = rs[i]!;
    const amt = kind === 'hit' ? r.gainOnHit : kind === 'block' ? r.gainOnBlock : r.gainOnHurt;
    if (amt > 0) gainResource(ctx, f, i, amt);
  }
}

function releaseVictimsOf(ctx: MatchContext, w: WorldState, a: FighterState): void {
  for (const v of w.fighters) {
    if (v.state === CS.THROWN && v.throwBy === a.slot) {
      v.throwBy = -1;
      v.throwTech = 0;
      setState(ctx, w, v, CS.IDLE);
    }
  }
}

export function applyHit(ctx: MatchContext, w: WorldState, h: PendingHit): void {
  const d = w.fighters[h.defender]!;
  const a = h.attacker >= 0 ? w.fighters[h.attacker]! : null;
  const fromFighter = h.src === 'fighter' && a !== null;
  if (fromFighter) a!.hitMask[d.slot] = a!.hitMask[d.slot]! | (1 << h.group);
  if (h.src === 'projectile') {
    const p = w.projectiles[h.proj]!;
    p.hitMask |= 1 << d.slot;
    p.durability--;
    if (p.durability <= 0) p.dead = true;
  }
  const hit = h.hit;
  const adv = a ? ctx.advantage[a.slot]![d.slot]! : NEUTRAL;
  const dsd = moveDef(ctx, d);
  const dfr = frameOf(ctx, d);
  const blocked = canBlock(ctx, w, d, h);

  // Guard point / parry
  if (!blocked && dfr.guardPoint && hit.guard !== GUARD.unblockable) {
    d.hitstop = 12;
    if (fromFighter) {
      a!.hitstop = 12;
      a!.landed = 2;
    }
    emit(w, 'vfx', 'parry', d.slot, h.x, h.y);
    emit(w, 'sfx', 'parry', d.slot, h.x, h.y);
    emit(w, 'text', 'parry', d.slot, d.x, d.y);
    if (dsd && dsd.onGuardPoint >= 0) setState(ctx, w, d, dsd.onGuardPoint);
    return;
  }

  // Armor absorbs the hit (damage, no stun)
  if (!blocked && dsd && (dfr.armor || d.armor > 0) && hit.guard !== GUARD.unblockable && h.src !== 'hazard') {
    const dmg = computeDamage(ctx, w, a, d, hit, 0, false);
    d.hp -= dmg;
    if (d.hp <= 0) {
      d.hp = w.training.enabled && w.training.infiniteHp ? 1 : 0;
      if (d.hp === 0) knockOut(w, d);
    }
    if (d.armor > 0) d.armor--;
    d.hitstop = hit.hitstop;
    if (fromFighter) {
      a!.hitstop = hit.hitstop;
      a!.landed = 1;
    }
    emit(w, 'vfx', 'armor', d.slot, h.x, h.y);
    emit(w, 'sfx', 'armor', d.slot, h.x, h.y);
    emit(w, 'flash', 'armor', d.slot, d.x, d.y, 4);
    if (!d.koFlag) return;
  }

  if (blocked) {
    const chip = mulPermille(hit.chip, adv.chip);
    if (chip > 0 && !(w.training.enabled && w.training.infiniteHp && d.slot === 1)) d.hp = Math.max(1, d.hp - chip);
    d.blockstun = hit.blockstun;
    d.hitstun = 0;
    const crouch = d.grounded && (isDown(currentDir(d)) || (w.training.enabled && d.slot === 1 && hit.guard === GUARD.low));
    if (!d.grounded) setState(ctx, w, d, CS.BLOCK_AIR);
    else setState(ctx, w, d, crouch ? CS.BLOCK_CROUCH : CS.BLOCK_STAND);
    d.blockstun = hit.blockstun;
    d.vx = hit.pushback * h.dir;
    if (fromFighter && atWall(ctx, w, d)) a!.vx = -((hit.pushback * h.dir) >> 1);
    d.hitstop = hit.hitstop;
    if (fromFighter) {
      a!.hitstop = hit.hitstop;
      a!.landed = 2;
    }
    if (a) {
      gainResource(ctx, a, charOf(ctx, a).meterRes, mulPermille(hit.meterGain >> 1, adv.meter));
      gainOnEvent(ctx, a, 'block');
    }
    gainResource(ctx, d, charOf(ctx, d).meterRes, hit.meterGain >> 2);
    emit(w, 'sfx', 'block', d.slot, h.x, h.y);
    emit(w, 'vfx', 'block', d.slot, h.x, h.y, h.dir);
    return;
  }

  // ---- Clean hit
  let counter = 0;
  if (dsd && h.src !== 'hazard' && dsd.kind !== MOVE_KIND.stance) {
    if (dsd.activeStart >= 0 && d.animTime < dsd.activeStart) counter = 1;
    else if (dsd.activeEnd >= 0 && d.animTime > dsd.activeEnd) counter = 2;
  } else if (d.state === CS.BACKDASH || (d.state === CS.LAND && d.timer > 0)) {
    counter = 2;
  }
  const dmg = computeDamage(ctx, w, a, d, hit, counter, true);
  d.hp -= dmg;
  d.comboHits++;
  d.comboDamage += dmg;
  d.comboScale = d.comboHits >= 2 ? Math.max(COMBO_SCALE_MIN, d.comboScale - COMBO_SCALE_STEP) : 1000;
  d.lastHitBy = a ? a.slot : -1;
  d.hurtAge = 0;
  d.counter = counter;
  d.armor = 0;
  if (d.hp <= 0) {
    if (w.training.enabled && w.training.infiniteHp) d.hp = 1;
    else {
      d.hp = 0;
      knockOut(w, d);
    }
  }
  releaseVictimsOf(ctx, w, d);
  d.hitstun = hit.hitstun + (counter ? 6 : 0);
  d.blockstun = 0;

  let launch = d.grounded ? hit.launch : hit.airLaunch ?? hit.launch ?? [256 + 128, 640];
  if (!launch && d.grounded && hit.knockdown > 0) launch = [256, 640];
  if (!launch && d.koFlag) launch = [512, 1024];
  if (!launch && d.state === CS.KNOCKDOWN) launch = [128, 512];
  if (!launch && counter === 2 && hit.damage >= 90) launch = [384, 896];

  if (launch) {
    const wgt = stats(ctx, d).weight;
    const lx = Math.trunc((launch[0] * 100) / wgt);
    const ly = Math.trunc((launch[1] * 200) / (100 + wgt));
    d.vx = lx * h.dir;
    d.vy = -ly;
    d.grounded = false;
    d.juggle += hit.juggleCost;
    d.pendingKnockdown = Math.max(d.pendingKnockdown, hit.knockdown || 1);
    if (hit.groundBounce && !d.groundBounced) d.pendingBounce |= 1;
    if (hit.wallBounce && !d.wallBounced) d.pendingBounce |= 2;
    if (d.koFlag) d.pendingKnockdown = 2;
    setState(ctx, w, d, CS.HIT_AIR);
  } else {
    const crouch = d.state === CS.CROUCH || d.state === CS.BLOCK_CROUCH || (dsd !== null && dsd.posture === POSTURE.crouch);
    setState(ctx, w, d, crouch ? CS.HIT_CROUCH : CS.HIT_STAND);
    d.vx = hit.pushback * h.dir;
    if (fromFighter && atWall(ctx, w, d)) a!.vx = -((hit.pushback * h.dir) >> 1);
  }

  d.hitstop = hit.hitstop + (counter ? 4 : 0);
  if (fromFighter) {
    a!.hitstop = d.hitstop;
    a!.landed = 1;
  }
  if (a) {
    const aw = charOf(ctx, a).awakening;
    let gain = mulPermille(hit.meterGain, adv.meter);
    if (a.awakened !== 0 && aw) gain = mulPermille(gain, aw.meterGain);
    gainResource(ctx, a, charOf(ctx, a).meterRes, gain);
    gainOnEvent(ctx, a, 'hit');
    a.damageDealt += dmg;
    if (d.comboHits > a.maxCombo) a.maxCombo = d.comboHits;
  }
  gainResource(ctx, d, charOf(ctx, d).meterRes, hit.meterGain >> 2);
  gainOnEvent(ctx, d, 'hurt');

  emit(w, 'sfx', counter ? 'counter' : hit.sfx, d.slot, h.x, h.y);
  emit(w, 'vfx', counter ? 'counter' : `spark_${hit.spark}`, d.slot, h.x, h.y, h.dir);
  emit(w, 'flash', 'hit', d.slot, d.x, d.y, counter ? 6 : 3);
  if (hit.shake > 0 || counter) emit(w, 'shake', h.dir > 0 ? 'h' : 'h', d.slot, h.x, h.y, hit.shake + (counter ? 2 : 0));
  if (counter === 1) emit(w, 'text', 'counter', d.slot, d.x, d.y);
  if (counter === 2) emit(w, 'text', 'punish', d.slot, d.x, d.y);
  if (d.koFlag) {
    emit(w, 'ko', 'ko', d.slot, d.x, d.y);
    emit(w, 'sfx', 'ko', d.slot, d.x, d.y);
  }
}

export function computeDamage(
  ctx: MatchContext, w: WorldState, a: FighterState | null, d: FighterState, hit: CHit, counter: number, scaled: boolean,
): number {
  let dmg = hit.damage;
  if (scaled) dmg = mulPermille(dmg, d.comboHits === 0 ? 1000 : d.comboScale);
  if (a) {
    dmg = mulPermille(dmg, stats(ctx, a).attack);
    const aw = charOf(ctx, a).awakening;
    if (a.awakened !== 0 && aw) dmg = mulPermille(dmg, aw.damage);
    dmg = mulPermille(dmg, ctx.advantage[a.slot]![d.slot]!.damage);
  }
  dmg = mulPermille(dmg, stats(ctx, d).defense);
  if (counter === 1) dmg = mulPermille(dmg, 1100);
  else if (counter === 2) dmg = mulPermille(dmg, 1200);
  dmg = Math.max(dmg, hit.minDamage, hit.damage > 0 ? 1 : 0);
  if (a) for (const hook of ctx.hooks.modifyDamage) dmg = Math.max(0, hook({ attacker: a, defender: d, damage: dmg, world: w }) | 0);
  return dmg;
}

// ---------------------------------------------------------------- throws

export function resolveThrows(ctx: MatchContext, w: WorldState): void {
  // New throw attempts
  const fs = onStage(w);
  for (const a of fs) {
    if (a.hitstop > 0 || a.landed !== 0) continue;
    const sd = moveDef(ctx, a);
    if (!sd || !sd.throwDef) continue;
    const fr = frameOf(ctx, a);
    if (fr.throwBoxes.length === 0) continue;
    for (const d of fs) {
      if (d.team === a.team || !d.grounded || d.koFlag) continue;
      const any = sd.throwDef.anyState;
      if (isInvulnerable(ctx, d) || (!any && (d.throwInvuln > 0 || d.hitstun > 0 || d.blockstun > 0))) continue;
      if (d.state === CS.KNOCKDOWN || d.state === CS.THROWN || (!any && isHitState(d.state))) continue;
      const push = worldBox(d, frameOf(ctx, d).push);
      if (!fr.throwBoxes.some((tb) => overlap(worldBox(a, tb), push))) continue;
      a.landed = 1;
      d.throwBy = a.slot;
      d.throwTimer = sd.throwDef.holdFrames;
      d.throwTech = sd.throwDef.techWindow;
      d.throwState = a.state;
      d.vx = 0;
      d.vy = 0;
      d.facing = -a.facing;
      d.hitstun = 0;
      d.blockstun = 0;
      setState(ctx, w, d, CS.THROWN);
      const g = sd.throwDef.onGrab;
      if (g >= 0) {
        // Cinematic: the thrower moves on to its scripted state, which holds the victim.
        setState(ctx, w, a, g);
        a.landed = 1;
        const gd = moveDef(ctx, a)!.throwDef!;
        d.throwTimer = gd.holdFrames;
        d.throwTech = gd.techWindow;
        d.throwState = a.state;
        emit(w, 'sfx', 'super', a.slot, d.x, d.y);
      } else {
        emit(w, 'sfx', 'throw', a.slot, d.x, d.y);
        emit(w, 'text', 'throw', a.slot, a.x, a.y);
      }
      break;
    }
  }
  // Held victims
  for (const d of w.fighters) {
    if (d.state !== CS.THROWN || d.throwBy < 0) continue;
    const a = w.fighters[d.throwBy]!;
    const sd = moveDef(ctx, a);
    if (a.state !== d.throwState || !sd?.throwDef) {
      d.throwBy = -1;
      setState(ctx, w, d, CS.IDLE);
      continue;
    }
    if (!sd.throwDef.inPlace) d.x = a.x + a.facing * (16 << 8);
    d.y = 0;
    if (d.throwTimer > 0) d.throwTimer--;
    if (d.throwTimer > 0) continue;
    const td = sd.throwDef;
    const dir = td.backThrow ? -a.facing : a.facing;
    if (td.backThrow && !td.inPlace) d.x = a.x - a.facing * (16 << 8);
    const throwHit: CHit = {
      damage: td.damage, chip: 0, minDamage: 0, hitstun: 30, blockstun: 0, hitstop: 8, guard: GUARD.unblockable,
      pushback: 0, launch: td.launch, airLaunch: null, knockdown: 2, groundBounce: false, wallBounce: false, otg: false,
      juggleCost: 0, meterGain: 60, spark: 'heavy', sfx: 'hit_heavy', shake: 4, airUnblockable: true,
    };
    if (sd.cinematic) {
      // The finishing blow of a cutscene lands hard.
      throwHit.hitstop = 18;
      throwHit.spark = 'super';
      throwHit.shake = 10;
      throwHit.meterGain = 0;
    }
    d.throwBy = -1;
    d.state = CS.IDLE; // leave THROWN so applyHit can launch
    applyHit(ctx, w, { src: 'fighter', attacker: a.slot, defender: d.slot, hit: throwHit, x: d.x, y: d.y - (16 << 8), dir, group: 7, proj: -1 });
  }
}

// ---------------------------------------------------------- projectiles

export function updateProjectiles(ctx: MatchContext, w: WorldState): void {
  const half = stageHalfWidth(ctx, w) + (48 << 8);
  for (const p of w.projectiles) {
    if (p.dead) continue;
    const def = charOf(ctx, w.fighters[p.owner]!).projectiles[p.def]!;
    p.vy += def.gravity;
    p.x += p.vx;
    p.y += p.vy;
    p.life--;
    p.animTick++;
    if (def.rehit > 0 && p.animTick % def.rehit === 0) p.hitMask = 0;
    if (p.life <= 0 || p.x > half || p.x < -half || (def.gravity > 0 && p.y >= 0)) {
      p.dead = true;
      emit(w, 'vfx', 'fizzle', p.owner, p.x, p.y);
    }
  }
}

export function removeDeadProjectiles(w: WorldState): void {
  if (w.projectiles.some((p) => p.dead)) w.projectiles = w.projectiles.filter((p) => !p.dead);
}

// ---------------------------------------------------- pushboxes & walls

export function resolvePushAndBounds(ctx: MatchContext, w: WorldState): void {
  const fs = onStage(w);
  const half = stageHalfWidth(ctx, w);
  // Pushbox separation
  for (let i = 0; i < fs.length; i++) {
    for (let j = i + 1; j < fs.length; j++) {
      const a = fs[i]!;
      const b = fs[j]!;
      if (a.state === CS.THROWN || b.state === CS.THROWN || a.state === CS.TRANSITION || b.state === CS.TRANSITION) continue;
      if (a.koFlag || b.koFlag) continue;
      const pa = worldBox(a, frameOf(ctx, a).push);
      const pb = worldBox(b, frameOf(ctx, b).push);
      if (!overlap(pa, pb)) continue;
      const aLeft = a.x < b.x || (a.x === b.x && a.facing > 0);
      const ov = aLeft ? pa.x + pa.w - pb.x : pb.x + pb.w - pa.x;
      const halfOv = ov >> 1;
      if (aLeft) {
        a.x -= halfOv;
        b.x += ov - halfOv;
      } else {
        a.x += halfOv;
        b.x -= ov - halfOv;
      }
    }
  }
  // One-screen separation limit (keeps the camera framing everyone).
  let minX = Infinity;
  let maxX = -Infinity;
  for (const f of fs) {
    if (f.koFlag) continue;
    minX = Math.min(minX, f.x);
    maxX = Math.max(maxX, f.x);
  }
  if (maxX - minX > MAX_SEPARATION) {
    const center = (minX + maxX) >> 1;
    const lim = MAX_SEPARATION >> 1;
    for (const f of fs) {
      if (f.x > center + lim) f.x = center + lim;
      if (f.x < center - lim) f.x = center - lim;
    }
  }
  // Stage walls, wall bounces and arena transitions
  for (const f of fs) {
    const pw = stats(ctx, f).pushWidth >> 1;
    const lo = -half + pw;
    const hi = half - pw;
    let side = 0;
    if (f.x < lo) {
      f.x = lo;
      side = -1;
    } else if (f.x > hi) {
      f.x = hi;
      side = 1;
    }
    if (side === 0) continue;
    const intoWall = (side > 0 && f.vx > 0) || (side < 0 && f.vx < 0);
    if (!intoWall) continue;
    if (isHitState(f.state) && f.state !== CS.KNOCKDOWN && w.stage.transitionTimer === 0) {
      if (startTransition(ctx, w, f, side)) continue;
    }
    if ((f.pendingBounce & 2) && !f.wallBounced && !f.grounded) {
      f.wallBounced = true;
      f.pendingBounce &= ~2;
      f.vx = -Math.trunc((f.vx * 6) / 10);
      f.vy = -(3 << 8);
      f.hitstun = Math.max(f.hitstun, 20);
      setState(ctx, w, f, CS.WALL_BOUNCE);
      emit(w, 'vfx', 'wallsplat', f.slot, f.x, f.y - (16 << 8), side);
      emit(w, 'sfx', 'bounce', f.slot, f.x, f.y);
      emit(w, 'shake', 'h', f.slot, f.x, f.y, 4);
    } else if (!f.grounded && isHitState(f.state)) {
      f.vx = 0;
    }
  }
}
