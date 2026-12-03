/**
 * Modular Stage Manager (simulation side): timed/proximity hazards with
 * telegraph frames, destructible & interactive props, and arena transitions.
 * Everything here is deterministic and lives inside the world snapshot.
 */
import { IN_INTERACT } from '../core/input';
import { bufAt, bufPressed, packButtons } from './commands';
import { applyHit, canBeHit, type PendingHit } from './combat';
import { setState } from './fighter';
import { CS, type FighterState, type HazardState, type MatchContext, type PropState, type StageState, type WorldState } from './types';
import { charOf, emit, frameOf, knockOut, moveDef, onStage, overlap, worldBox } from './world';

export function createStageState(ctx: MatchContext, layout: number): StageState {
  const l = ctx.stage.layouts[layout]!;
  return {
    layout,
    hazards: l.hazards.map((): HazardState => ({ timer: 0, cooldown: 0, phase: 0, hitMask: 0 })),
    props: l.interactables.map((p): PropState => ({ hp: p.hp, respawn: 0, thrownBy: -1, x: p.x, y: p.y, vx: 0, vy: 0 })),
    transitionTimer: 0,
    transitionVictim: -1,
    transitionTarget: -1,
  };
}

function layoutOf(ctx: MatchContext, w: WorldState) {
  return ctx.stage.layouts[w.stage.layout]!;
}

// ------------------------------------------------------------- interaction

/** Neutral-state Interact press near a live prop. Returns true when consumed. */
export function tryInteract(ctx: MatchContext, w: WorldState, f: FighterState): boolean {
  const bit = packButtons(IN_INTERACT);
  if (!(bufPressed(bufAt(f, 0)) & bit)) return false;
  const l = layoutOf(ctx, w);
  for (let i = 0; i < l.interactables.length; i++) {
    const def = l.interactables[i]!;
    const st = w.stage.props[i]!;
    if (st.hp <= 0 || st.thrownBy >= 0) continue;
    const zone = { x: def.x + def.zone.x, y: def.y + def.zone.y, w: def.zone.w, h: def.zone.h };
    const me = worldBox(f, frameOf(ctx, f).push);
    if (!overlap(zone, me)) continue;
    const meterRes = charOf(ctx, f).meterRes;
    if (def.meterCost > 0 && (meterRes < 0 || f.res[meterRes]! < def.meterCost)) {
      emit(w, 'sfx', 'denied', f.slot, f.x, f.y);
      return true;
    }
    if (def.meterCost > 0) f.res[meterRes] = f.res[meterRes]! - def.meterCost;
    f.buf[f.bufHead] = f.buf[f.bufHead]! & ~(bit << 4);
    emit(w, 'sfx', 'interact', f.slot, def.x, def.y);
    if (def.action === 'throw') {
      st.thrownBy = f.slot;
      st.x = f.x + f.facing * (10 << 8);
      st.y = -(20 << 8);
      st.vx = f.facing * (5 << 8);
      st.vy = -(1 << 8);
      setState(ctx, w, f, CS.LAND);
      f.timer = 12;
    } else if (def.action === 'vault') {
      f.facing = def.x > f.x ? 1 : -1;
      f.vx = f.facing * (3 << 8);
      f.vy = -(7 << 8);
      f.grounded = false;
      f.invuln = 24;
      setState(ctx, w, f, CS.JUMP);
      emit(w, 'vfx', 'dust', f.slot, f.x, f.y, f.facing);
    } else {
      // Stage launch: the prop springs, striking everyone else in its zone.
      st.hp = 0;
      st.respawn = def.respawn;
      emit(w, 'vfx', 'debris', f.slot, def.x, def.y - (10 << 8));
      for (const d of onStage(w)) {
        if (d.team === f.team || !canBeHit(ctx, d, def.hit)) continue;
        if (!overlap(zone, worldBox(d, frameOf(ctx, d).push))) continue;
        applyHit(ctx, w, { src: 'prop', attacker: f.slot, defender: d.slot, hit: def.hit, x: d.x, y: d.y - (16 << 8), dir: d.x >= def.x ? 1 : -1, group: 0, proj: -1 });
      }
    }
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ update

export function updateStage(ctx: MatchContext, w: WorldState, out: PendingHit[]): void {
  const l = layoutOf(ctx, w);
  const fighting = w.stage.transitionTimer === 0;

  // Hazards
  for (let i = 0; i < l.hazards.length; i++) {
    const def = l.hazards[i]!;
    const st = w.stage.hazards[i]!;
    const prevPhase = st.phase;
    if (def.timed) {
      st.timer = (st.timer + 1) % def.period;
      const t = (st.timer + def.offset) % def.period;
      const activeAt = def.period - def.active;
      const warnAt = activeAt - def.telegraph;
      st.phase = t >= activeAt ? 2 : t >= warnAt ? 1 : 0;
    } else {
      if (st.cooldown > 0) st.cooldown--;
      if (st.phase === 0 && st.cooldown === 0) {
        if (onStage(w).some((f) => Math.abs(f.x - def.x) <= def.radius)) {
          st.phase = 1;
          st.timer = def.telegraph;
        }
      } else if (st.phase > 0) {
        if (st.timer > 0) st.timer--;
        if (st.timer === 0) {
          if (st.phase === 1) {
            st.phase = 2;
            st.timer = def.active;
          } else {
            st.phase = 0;
            st.cooldown = def.period;
          }
        }
      }
    }
    if (st.phase !== prevPhase) {
      if (st.phase === 1) {
        emit(w, 'sfx', def.sfxWarn, -1, def.x, 0);
        emit(w, 'vfx', 'telegraph', -1, def.x, 0, def.telegraph);
      } else if (st.phase === 2) {
        st.hitMask = 0;
        emit(w, 'sfx', def.sfxActive, -1, def.x, 0);
        emit(w, 'vfx', 'hazard', -1, def.x, def.box.y, def.active);
      }
    }
    if (st.phase === 2 && fighting) {
      const hb = { x: def.x + def.box.x, y: def.box.y, w: def.box.w, h: def.box.h };
      for (const d of onStage(w)) {
        if (st.hitMask & (1 << d.slot) || !canBeHit(ctx, d, def.hit)) continue;
        if (frameOf(ctx, d).hurt.some((hu) => overlap(hb, worldBox(d, hu)))) {
          st.hitMask |= 1 << d.slot;
          out.push({ src: 'hazard', attacker: -1, defender: d.slot, hit: def.hit, x: d.x, y: d.y - (14 << 8), dir: d.x >= def.x ? 1 : -1, group: 0, proj: -1 });
        }
      }
    }
  }

  // Props: respawn, thrown flight, destruction by attacks
  for (let i = 0; i < l.interactables.length; i++) {
    const def = l.interactables[i]!;
    const st = w.stage.props[i]!;
    if (st.hp <= 0) {
      if (def.respawn > 0) {
        if (st.respawn > 0) st.respawn--;
        if (st.respawn === 0) {
          st.hp = def.hp;
          st.x = def.x;
          st.y = def.y;
          emit(w, 'vfx', 'respawn', -1, def.x, def.y);
        }
      }
      continue;
    }
    if (st.thrownBy >= 0) {
      st.x += st.vx;
      st.vy += 32;
      st.y += st.vy;
      const pb = { x: st.x + def.box.x, y: st.y + def.box.y, w: def.box.w, h: def.box.h };
      const owner = w.fighters[st.thrownBy]!;
      let done = st.y >= 0 || Math.abs(st.x) > ctx.stage.layouts[w.stage.layout]!.halfWidth;
      for (const d of onStage(w)) {
        if (done) break;
        if (d.team === owner.team || !canBeHit(ctx, d, def.hit)) continue;
        if (frameOf(ctx, d).hurt.some((hu) => overlap(pb, worldBox(d, hu)))) {
          out.push({ src: 'prop', attacker: owner.slot, defender: d.slot, hit: def.hit, x: st.x, y: st.y, dir: st.vx >= 0 ? 1 : -1, group: 0, proj: -1 });
          done = true;
        }
      }
      if (done) {
        st.hp = 0;
        st.thrownBy = -1;
        st.respawn = def.respawn;
        emit(w, 'vfx', 'debris', -1, st.x, st.y);
        emit(w, 'sfx', 'break', -1, st.x, st.y);
      }
      continue;
    }
    // Attacks damage destructible props
    for (const a of onStage(w)) {
      const sd = moveDef(ctx, a);
      if (!sd || a.hitstop > 0) continue;
      const fr = frameOf(ctx, a);
      if (fr.hit.length === 0 || a.landed !== 0) continue;
      const pb = { x: st.x + def.box.x, y: st.y + def.box.y, w: def.box.w, h: def.box.h };
      if (fr.hit.some((hb) => overlap(worldBox(a, hb), pb))) {
        const hit = sd.hits[fr.hitGroup] ?? sd.hits[0]!;
        st.hp -= Math.max(1, hit.damage);
        a.landed = 3;
        a.hitstop = 4;
        emit(w, 'vfx', st.hp <= 0 ? 'debris' : 'chip', a.slot, st.x, st.y - (8 << 8));
        emit(w, 'sfx', st.hp <= 0 ? 'break' : 'block', a.slot, st.x, st.y);
        if (st.hp <= 0) {
          st.hp = 0;
          st.respawn = def.respawn;
        }
      }
    }
  }

  for (const hook of ctx.hooks.onStageTick) hook({ world: w });
}

// -------------------------------------------------------------- transitions

/** Called when a launched fighter slams into a wall. Returns true if a transition began. */
export function startTransition(ctx: MatchContext, w: WorldState, f: FighterState, side: number): boolean {
  const l = layoutOf(ctx, w);
  const t = l.transitions.find((tr) => tr.side === side);
  if (!t) return false;
  const speed = f.vx < 0 ? -f.vx : f.vx;
  if (speed < t.minSpeed || f.koFlag) return false;
  w.stage.transitionTimer = t.sequenceFrames;
  w.stage.transitionVictim = f.slot;
  w.stage.transitionTarget = t.toLayout;
  f.hp = Math.max(w.training.enabled && w.training.infiniteHp ? 1 : 0, f.hp - t.damage);
  if (f.hp === 0) knockOut(w, f);
  f.vx = 0;
  f.vy = 0;
  setState(ctx, w, f, CS.TRANSITION);
  emit(w, 'transition', t.id, f.slot, f.x, f.y, t.sequenceFrames);
  emit(w, 'sfx', 'transition', f.slot, f.x, f.y);
  emit(w, 'shake', 'h', f.slot, f.x, f.y, 6);
  return true;
}

/** Advances an in-progress arena transition. Returns true while it is running. */
export function updateTransition(ctx: MatchContext, w: WorldState): boolean {
  const s = w.stage;
  if (s.transitionTimer === 0) return false;
  s.transitionTimer--;
  if (s.transitionTimer > 0) return true;
  // Swap to the new layout and land both fighters in it.
  const target = s.transitionTarget;
  const victim = w.fighters[s.transitionVictim]!;
  const next = createStageState(ctx, target);
  w.stage = next;
  w.projectiles = [];
  const dist = ctx.stage.startDistance;
  let i = 0;
  for (const f of onStage(w)) {
    const isVictim = f.slot === victim.slot;
    f.x = isVictim ? dist >> 1 : -(dist >> 1) + (i++ << 12);
    f.y = 0;
    f.vx = 0;
    f.vy = 0;
    f.grounded = true;
    f.facing = isVictim ? -1 : 1;
    f.hitstop = 0;
    if (isVictim) {
      f.pendingKnockdown = 2;
      f.timer = 40;
      setState(ctx, w, f, f.koFlag ? CS.KO : CS.KNOCKDOWN);
    } else if (f.state !== CS.KO) {
      setState(ctx, w, f, CS.IDLE);
    }
  }
  emit(w, 'transition', 'arrive', victim.slot, victim.x, 0, target);
  return false;
}
