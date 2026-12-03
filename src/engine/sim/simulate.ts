/**
 * The deterministic 60 Hz simulation step and match/round flow.
 *
 *   step(ctx, world, inputs)  — advances exactly one frame (16.67 ms of game time)
 *
 * It never reads clocks, never uses Math.random, and never multiplies by a
 * frame delta. Given the same MatchContext, starting world and input stream,
 * every machine produces bit-identical worlds (verified via checksums).
 */
import { checksum } from '../core/checksum';
import { BUF_LEN, pushInput } from './commands';
import { applyHit, detectHits, removeDeadProjectiles, resolvePushAndBounds, resolveThrows, updateProjectiles, type PendingHit } from './combat';
import { resetFighterForRound, setState, updateFighter } from './fighter';
import { createStageState, updateStage, updateTransition } from './stage';
import { CS, PHASE, type FighterState, type MatchContext, type WorldState } from './types';
import { benchForRound, updateTag } from './tag';
import { emit, onStage } from './world';

const EVENT_KEYS = new Set(['events']);

function newFighter(slot: number, team: number, n: number): FighterState {
  return {
    slot, team, x: 0, y: 0, vx: 0, vy: 0, facing: 1, hp: 0, res: [],
    state: CS.IDLE, stateFrame: 0, anim: 0, animFrame: 0, animTick: 0, animTime: 0,
    grounded: true, airJumps: 0, airDashes: 0, hoverFrames: 0,
    hitstun: 0, blockstun: 0, hitstop: 0, invuln: 0, throwInvuln: 0, timer: 0,
    juggle: 0, comboHits: 0, comboDamage: 0, comboScale: 1000, groundBounced: false, wallBounced: false,
    hitMask: new Array(n).fill(0), landed: 0, armor: 0, awakened: 0, awakeningUsed: false,
    buf: new Array(BUF_LEN).fill(5), bufHead: 0, prevInput: 0,
    chargeBack: 0, chargeDown: 0, chargeBackLast: 0, chargeBackAge: 255, chargeDownLast: 0, chargeDownAge: 255,
    throwBy: -1, throwTimer: 0, throwTech: 0, throwState: -1, counter: 0, roundWins: 0,
    pendingKnockdown: 0, pendingBounce: 0, hurtAge: 255, wallTimer: 0, maxCombo: 0, damageDealt: 0, lastHitBy: -1, koFlag: false,
    benched: false, tagCooldown: 0, redHp: 0,
  };
}

export function createWorld(ctx: MatchContext): WorldState {
  const n = ctx.chars.length;
  const w: WorldState = {
    frame: 0,
    rng: ctx.config.seed | 0,
    phase: PHASE.INTRO,
    phaseTimer: ctx.config.introFrames,
    roundTimer: ctx.config.roundSeconds * 60,
    round: 0,
    roundWinner: -1,
    matchWinner: -1,
    superFreeze: 0,
    superFreezeOwner: -1,
    slowmo: 0,
    fighters: ctx.chars.map((_, i) => newFighter(i, ctx.config.teams[i] ?? i, n)),
    projectiles: [],
    stage: createStageState(ctx, ctx.stage.initialLayout),
    nextId: 1,
    training: { enabled: false, infiniteHp: false, infiniteMeter: false, dummyBlock: 0, dummyStance: 0, noTimer: false },
    events: [],
  };
  startRound(ctx, w);
  return w;
}

export function startRound(ctx: MatchContext, w: WorldState): void {
  w.round++;
  w.phase = PHASE.INTRO;
  w.phaseTimer = ctx.config.introFrames;
  w.roundTimer = ctx.config.roundSeconds * 60;
  w.roundWinner = -1;
  w.superFreeze = 0;
  w.slowmo = 0;
  w.projectiles = [];
  w.stage = createStageState(ctx, ctx.stage.initialLayout);
  benchForRound(ctx, w);
  positionFighters(ctx, w);
  for (const f of w.fighters) resetFighterForRound(ctx, w, f);
  emit(w, 'round', 'intro', -1, 0, 0, w.round);
}

export function positionFighters(ctx: MatchContext, w: WorldState): void {
  const fs = onStage(w);
  const n = fs.length;
  const dist = ctx.stage.startDistance;
  fs.forEach((f, i) => {
    f.x = n === 1 ? 0 : -(dist >> 1) + Math.trunc((dist * i) / (n - 1));
    f.y = 0;
    f.vx = 0;
    f.vy = 0;
    f.facing = f.x <= 0 ? 1 : -1;
  });
}

export function step(ctx: MatchContext, w: WorldState, inputs: readonly number[]): void {
  w.frame++;
  w.events = [];
  const fighting = w.phase === PHASE.FIGHT;
  const controls = ctx.config.controls;
  for (const f of w.fighters) pushInput(f, fighting && !f.benched ? inputs[controls[f.slot] ?? f.slot] ?? 0 : 0);

  if (w.superFreeze > 0) {
    w.superFreeze--;
    return;
  }
  if (updateTransition(ctx, w)) return;

  let simulate = true;
  if (w.slowmo > 0) {
    w.slowmo--;
    simulate = (w.slowmo & 1) === 0; // KO slow motion: half speed, deterministic
  }
  if (simulate) {
    const canAct = w.phase === PHASE.FIGHT;
    for (const f of w.fighters) if (!f.benched) updateFighter(ctx, w, f, canAct);
    if (canAct) updateTag(ctx, w);
    updateProjectiles(ctx, w);
    const hits: PendingHit[] = [];
    detectHits(ctx, w, hits);
    resolveThrows(ctx, w);
    updateStage(ctx, w, hits);
    for (const h of hits) applyHit(ctx, w, h);
    removeDeadProjectiles(w);
    resolvePushAndBounds(ctx, w);
    if (w.training.enabled && w.training.infiniteHp) {
      for (const f of w.fighters) {
        if (f.comboHits === 0 && f.hurtAge > 45 && f.hitstun === 0) f.hp = ctx.chars[f.slot]!.stats.maxHp;
      }
    }
  }
  updateRound(ctx, w);
}

function teamIds(w: WorldState): number[] {
  const teams: number[] = [];
  for (const f of w.fighters) if (!teams.includes(f.team)) teams.push(f.team);
  return teams;
}

function aliveTeams(w: WorldState): number[] {
  const teams: number[] = [];
  for (const f of w.fighters) if (!f.koFlag && !teams.includes(f.team)) teams.push(f.team);
  return teams;
}

function updateRound(ctx: MatchContext, w: WorldState): void {
  switch (w.phase) {
    case PHASE.INTRO:
      if (w.phaseTimer > 0) w.phaseTimer--;
      if (w.phaseTimer === 0) {
        w.phase = PHASE.FIGHT;
        emit(w, 'round', 'fight', -1, 0, 0, w.round);
        emit(w, 'sfx', 'round_start', -1, 0, 0);
      }
      break;
    case PHASE.FIGHT: {
      if (ctx.config.roundSeconds > 0 && !(w.training.enabled || w.training.noTimer) && w.stage.transitionTimer === 0) {
        if (w.roundTimer > 0) w.roundTimer--;
        if (w.roundTimer === 0) {
          // Time over: highest HP ratio wins (integer permille comparison).
          // Teams compare their summed health.
          let best = -1;
          let bestTeam = -1;
          let tie = false;
          for (const team of teamIds(w)) {
            let hp = 0;
            let max = 0;
            for (const f of w.fighters) {
              if (f.team !== team) continue;
              hp += f.hp;
              max += ctx.chars[f.slot]!.stats.maxHp;
            }
            const ratio = Math.trunc((hp * 1000) / max);
            if (ratio > best) {
              best = ratio;
              bestTeam = team;
              tie = false;
            } else if (ratio === best) tie = true;
          }
          emit(w, 'round', 'timeover', -1, 0, 0);
          endRound(ctx, w, tie ? -1 : bestTeam);
          break;
        }
      }
      const alive = aliveTeams(w);
      if (alive.length <= 1 && !w.training.enabled) {
        w.phase = PHASE.KO;
        w.phaseTimer = 150;
        w.slowmo = 60;
        w.roundWinner = alive.length === 1 ? alive[0]! : -1;
        for (const f of w.fighters) if (f.koFlag && f.state !== CS.KO && f.grounded && f.state !== CS.KNOCKDOWN) setState(ctx, w, f, CS.KO);
        emit(w, 'round', 'ko', -1, 0, 0, w.roundWinner);
      }
      break;
    }
    case PHASE.KO:
      for (const f of w.fighters) if (f.koFlag && f.grounded && f.state === CS.KNOCKDOWN) setState(ctx, w, f, CS.KO);
      if (w.phaseTimer > 0) w.phaseTimer--;
      if (w.phaseTimer === 0) endRound(ctx, w, w.roundWinner);
      break;
    case PHASE.ROUND_END:
      if (w.phaseTimer > 0) w.phaseTimer--;
      if (w.phaseTimer === 0) {
        const winnerTeam = w.fighters.find((f) => f.roundWins >= ctx.config.roundsToWin)?.team;
        if (winnerTeam !== undefined) {
          w.phase = PHASE.MATCH_END;
          w.matchWinner = winnerTeam;
          emit(w, 'round', 'match_end', -1, 0, 0, winnerTeam);
        } else {
          startRound(ctx, w);
        }
      }
      break;
    case PHASE.MATCH_END:
      break;
  }
}

function endRound(ctx: MatchContext, w: WorldState, winnerTeam: number): void {
  w.phase = PHASE.ROUND_END;
  w.phaseTimer = 120;
  w.roundWinner = winnerTeam;
  for (const f of w.fighters) {
    if (winnerTeam >= 0 && f.team === winnerTeam) {
      f.roundWins++;
      if (!f.koFlag && f.grounded && !f.benched) {
        f.vx = 0;
        setState(ctx, w, f, CS.WIN);
      }
    }
    if (winnerTeam < 0) f.roundWins++; // draw: everyone gets the round
  }
  emit(w, 'round', 'winner', -1, 0, 0, winnerTeam);
}

// ------------------------------------------------------------- snapshots

/** Deep copy of the world (rollback snapshot / save state). */
export function snapshot(w: WorldState): WorldState {
  return structuredClone(w);
}

/** Deterministic state checksum (excludes presentation event queues). */
export function worldChecksum(w: WorldState): number {
  return checksum(w, EVENT_KEYS);
}
