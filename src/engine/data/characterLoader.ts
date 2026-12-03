/**
 * Character Loader: turns M.U.G.E.N.-style JSON definitions into compiled,
 * fixed-point structures the simulation can run without touching floats or
 * strings in hot paths. Templates (`extends`) provide shared animations,
 * normals and boxes so individual characters only describe what is unique.
 */
import { toFP, toPermille } from '../core/fixed';
import { parseCommandInput } from '../sim/commands';
import type {
  AnimJson, BoxJson, CharacterJson, CharacterTemplateJson, HitJson, MoveStateJson, ProjectileJson, StatsJson,
} from './schema';
import {
  CANCEL_BIT, CORE_STATE_ANIMS, GUARD, MOVE_BASE, MOVE_KIND, POSTURE, CS,
  type CAnim, type CAwakening, type CBox, type CCommand, type CFrame, type CHit, type CProjectile,
  type CResource, type CState, type CStats, type CompiledCharacter,
} from '../sim/types';

export class DataError extends Error {
  constructor(public readonly source: string, message: string) {
    super(`[${source}] ${message}`);
  }
}

const DEFAULT_PIVOT: [number, number] = [16, 31];

export function box(b: BoxJson): CBox {
  return { x: toFP(b[0]), y: toFP(b[1]), w: toFP(b[2]), h: toFP(b[3]) };
}

/** Deep-ish merge of a character over its template. */
export function applyTemplate(char: CharacterJson, tpl: CharacterTemplateJson | undefined): CharacterJson {
  if (!tpl) return char;
  const cmdNames = new Set(char.commands.map((c) => c.name));
  return {
    ...char,
    stats: { ...(tpl.stats ?? {}), ...char.stats } as StatsJson,
    resources: char.resources ?? tpl.resources,
    animations: { ...(tpl.animations ?? {}), ...char.animations },
    states: { ...(tpl.states ?? {}), ...char.states },
    commands: [...char.commands, ...(tpl.commands ?? []).filter((c) => !cmdNames.has(c.name))],
    projectiles: { ...(tpl.projectiles ?? {}), ...(char.projectiles ?? {}) },
    defaultBoxes: char.defaultBoxes ?? tpl.defaultBoxes,
    cpu: { ...(tpl.cpu ?? {}), ...(char.cpu ?? {}) },
  };
}

function compileHit(h: HitJson | undefined, src: string): CHit {
  const hit = h ?? { damage: 0, hitstun: 0, blockstun: 0 };
  if (typeof hit.damage !== 'number' || typeof hit.hitstun !== 'number' || typeof hit.blockstun !== 'number') {
    throw new DataError(src, 'hit requires numeric damage, hitstun and blockstun');
  }
  const guard = hit.guard ?? 'mid';
  if (!(guard in GUARD)) throw new DataError(src, `unknown guard type "${guard}"`);
  return {
    damage: hit.damage | 0,
    chip: (hit.chip ?? Math.floor(hit.damage / 8)) | 0,
    minDamage: (hit.minDamage ?? 0) | 0,
    hitstun: hit.hitstun | 0,
    blockstun: hit.blockstun | 0,
    hitstop: (hit.hitstop ?? 6) | 0,
    guard: GUARD[guard],
    pushback: toFP(hit.pushback ?? 2),
    launch: hit.launch ? [toFP(hit.launch[0]), toFP(hit.launch[1])] : null,
    airLaunch: hit.airLaunch ? [toFP(hit.airLaunch[0]), toFP(hit.airLaunch[1])] : null,
    knockdown: hit.knockdown === 'hard' ? 2 : hit.knockdown === 'soft' ? 1 : 0,
    groundBounce: !!hit.groundBounce,
    wallBounce: !!hit.wallBounce,
    otg: !!hit.otg,
    juggleCost: (hit.juggleCost ?? 1) | 0,
    meterGain: (hit.meterGain ?? Math.floor(hit.damage / 2)) | 0,
    spark: hit.spark ?? 'light',
    sfx: hit.sfx ?? (hit.damage >= 90 ? 'hit_heavy' : hit.damage >= 50 ? 'hit_medium' : 'hit_light'),
    shake: (hit.shake ?? (hit.damage >= 90 ? 4 : hit.damage >= 50 ? 2 : 0)) | 0,
    airUnblockable: !!hit.airUnblockable,
  };
}

function compileStats(s: StatsJson, resIndex: Record<string, number>, src: string): CStats {
  const req: Array<keyof StatsJson> = ['maxHp', 'walkSpeed', 'jumpVelocity', 'gravity'];
  for (const k of req) if (typeof s[k] !== 'number') throw new DataError(src, `stats.${k} must be a number`);
  const fl = s.flight ?? null;
  return {
    maxHp: s.maxHp | 0,
    weight: (s.weight ?? 100) | 0,
    walk: toFP(s.walkSpeed),
    backWalk: toFP(s.backWalkSpeed ?? s.walkSpeed * 0.8),
    dash: toFP(s.dashSpeed ?? 4),
    dashFrames: (s.dashFrames ?? 14) | 0,
    backdash: toFP(s.backdashSpeed ?? 3.5),
    backdashFrames: (s.backdashFrames ?? 16) | 0,
    jumpVy: toFP(s.jumpVelocity),
    jumpVx: toFP(s.jumpForwardSpeed ?? 1.6),
    gravity: toFP(s.gravity),
    maxFall: toFP(s.maxFallSpeed ?? 7),
    airJumps: (s.airJumps ?? 0) | 0,
    airDashes: (s.airDashes ?? 0) | 0,
    airDashSpeed: toFP(s.airDashSpeed ?? 4),
    airDashFrames: (s.airDashFrames ?? 12) | 0,
    wallJump: !!s.wallJump,
    wallCling: !!s.wallCling,
    flight: fl
      ? {
          mode: fl.mode,
          fuelRes: fl.fuelResource ? resIndex[fl.fuelResource] ?? -1 : -1,
          fuelPerFrame: (fl.fuelPerFrame ?? 1) | 0,
          speed: toFP(fl.speed),
          maxFrames: (fl.maxFrames ?? 90) | 0,
        }
      : null,
    pushWidth: toFP(s.pushWidth ?? 12),
    attack: toPermille(s.attack ?? 1),
    defense: toPermille(s.defense ?? 1),
  };
}

function compileAnim(name: string, a: AnimJson, def: CharacterJson, projIndex: Record<string, number>, src: string): CAnim {
  if (!Array.isArray(a.frames) || a.frames.length === 0) throw new DataError(src, `animation "${name}" has no frames`);
  const db = def.defaultBoxes;
  const air = /^(jump|fall|air|hitAir|j)/.test(name);
  const crouch = /crouch|^2|low/i.test(name);
  const defHurt = db ? box(air ? db.air : crouch ? db.crouch : db.stand) : { x: toFP(-7), y: toFP(-28), w: toFP(14), h: toFP(28) };
  const defPush = db ? box(crouch ? db.crouchPush : db.push) : { x: toFP(-6), y: toFP(-24), w: toFP(12), h: toFP(24) };
  let prevHurt: CBox[] = [defHurt];
  let prevPush: CBox = defPush;
  let length = 0;
  const frames: CFrame[] = a.frames.map((f, i) => {
    if (typeof f.sprite !== 'string') throw new DataError(src, `animation "${name}" frame ${i} missing sprite`);
    const ticks = Math.max(1, (f.ticks ?? 1) | 0);
    length += ticks;
    const hurt = f.hurt ? f.hurt.map(box) : prevHurt;
    const push = f.push === null ? { x: 0, y: 0, w: 0, h: 0 } : f.push ? box(f.push) : prevPush;
    prevHurt = hurt;
    prevPush = push;
    let spawn = -1;
    if (f.spawn) {
      const p = projIndex[f.spawn];
      if (p === undefined) throw new DataError(src, `animation "${name}" spawns unknown projectile "${f.spawn}"`);
      spawn = p;
    }
    const pivot = f.pivot ?? DEFAULT_PIVOT;
    return {
      sprite: f.sprite,
      ticks,
      pivotX: pivot[0],
      pivotY: pivot[1],
      offX: f.offset?.[0] ?? 0,
      offY: f.offset?.[1] ?? 0,
      hurt,
      hit: (f.hit ?? []).map(box),
      push,
      throwBoxes: (f.throw ?? []).map(box),
      armor: !!f.armor,
      guardPoint: !!f.guardPoint,
      invuln: !!f.invuln,
      hitGroup: (f.hitGroup ?? 0) | 0,
      velocity: f.velocity ? [toFP(f.velocity[0]), toFP(f.velocity[1])] : null,
      spawn,
      sfx: f.sfx ?? null,
      vfx: f.vfx ?? null,
    };
  });
  return { name, loop: !!a.loop, loopFrom: (a.loopFrom ?? 0) | 0, frames, length };
}

const KIND_PRIORITY: Record<string, number> = { awakening: 50, super: 40, special: 30, throw: 25, command: 20, parry: 22, stance: 18, normal: 10 };
const LEVEL_OF_KIND: Record<string, number> = {
  normal: CANCEL_BIT.normal, throw: CANCEL_BIT.normal, parry: CANCEL_BIT.normal, stance: CANCEL_BIT.special,
  command: CANCEL_BIT.command, special: CANCEL_BIT.special, super: CANCEL_BIT.super, awakening: CANCEL_BIT.awakening,
};

export function cancelLevelOf(kind: number): number {
  const name = Object.keys(MOVE_KIND).find((k) => MOVE_KIND[k as keyof typeof MOVE_KIND] === kind) ?? 'normal';
  return LEVEL_OF_KIND[name] ?? CANCEL_BIT.normal;
}

export function compileCharacter(
  raw: CharacterJson,
  templates: Record<string, CharacterTemplateJson>,
  origin: string | null = null,
): CompiledCharacter {
  const src = `character:${raw?.id ?? '?'}`;
  if (!raw || raw.schema !== 'mlb.character/1') throw new DataError(src, 'schema must be "mlb.character/1"');
  if (!/^[a-z0-9_-]{2,32}$/.test(raw.id)) throw new DataError(src, 'id must match [a-z0-9_-]{2,32}');
  if (raw.extends && !templates[raw.extends]) throw new DataError(src, `unknown template "${raw.extends}"`);
  const def = applyTemplate(raw, raw.extends ? templates[raw.extends] : undefined);
  if (!Array.isArray(def.groups) || def.groups.length === 0) throw new DataError(src, 'groups must list at least one group');
  if (!Array.isArray(def.palettes) || def.palettes.length === 0) throw new DataError(src, 'at least one palette is required');

  // Resources
  const resources: CResource[] = (def.resources ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    max: r.max | 0,
    start: r.start | 0,
    regen: (r.regenPerFrame ?? 0) | 0,
    decay: (r.decayPerFrame ?? 0) | 0,
    segments: (r.segments ?? 1) | 0,
    color: r.color ?? '#3cf',
    gainOnHit: (r.gainOnHit ?? 0) | 0,
    gainOnBlock: (r.gainOnBlock ?? 0) | 0,
    gainOnHurt: (r.gainOnHurt ?? 0) | 0,
  }));
  const resIndex: Record<string, number> = {};
  resources.forEach((r, i) => (resIndex[r.id] = i));
  const meterRes = resources.findIndex((r) => r.kind === 'meter');

  const stats = compileStats(def.stats, resIndex, src);

  // Projectiles (names first, anims referenced after)
  const projNames = Object.keys(def.projectiles ?? {});
  const projIndex: Record<string, number> = {};
  projNames.forEach((n, i) => (projIndex[n] = i));

  // Animations
  const animNames = Object.keys(def.animations);
  const animIndex: Record<string, number> = {};
  const anims = animNames.map((n, i) => {
    animIndex[n] = i;
    return compileAnim(n, def.animations[n]!, def, projIndex, src);
  });
  const coreAnims = CORE_STATE_ANIMS.map((cands, si) => {
    for (const c of cands) if (animIndex[c] !== undefined) return animIndex[c]!;
    if (si === CS.IDLE) throw new DataError(src, 'an "idle" animation is required');
    return animIndex['idle']!;
  });

  const projectiles: CProjectile[] = projNames.map((n) => {
    const p = def.projectiles![n] as ProjectileJson;
    const anim = animIndex[p.anim];
    if (anim === undefined) throw new DataError(src, `projectile "${n}" uses unknown animation "${p.anim}"`);
    return {
      name: n,
      anim,
      vx: toFP(p.speed[0]),
      vy: toFP(p.speed[1]),
      life: p.life | 0,
      durability: Math.max(1, p.durability | 0),
      gravity: toFP(p.gravity ?? 0),
      spawnX: toFP(p.spawnOffset[0]),
      spawnY: toFP(p.spawnOffset[1]),
      hitbox: box(p.hitbox),
      hit: compileHit(p.hit, `${src} projectile ${n}`),
      trail: !!p.trail,
    };
  });

  // States
  const stateNames = Object.keys(def.states);
  const stateIndex: Record<string, number> = {};
  stateNames.forEach((n, i) => (stateIndex[n] = MOVE_BASE + i));
  const resolveState = (name: string | undefined, fallback: number, ctx: string): number => {
    if (!name) return fallback;
    const core = ['idle', 'crouch', 'jump', 'land', 'fall'];
    if (core.includes(name)) return name === 'crouch' ? CS.CROUCH : name === 'jump' || name === 'fall' ? CS.JUMP : name === 'land' ? CS.LAND : CS.IDLE;
    const idx = stateIndex[name];
    if (idx === undefined) throw new DataError(src, `${ctx} references unknown state "${name}"`);
    return idx;
  };

  const states: CState[] = stateNames.map((n, i) => {
    const s = def.states[n] as MoveStateJson;
    if (!(s.kind in MOVE_KIND)) throw new DataError(src, `state "${n}" has unknown kind "${s.kind}"`);
    if (!(s.posture in POSTURE)) throw new DataError(src, `state "${n}" has unknown posture "${s.posture}"`);
    const anim = animIndex[s.anim];
    if (anim === undefined) throw new DataError(src, `state "${n}" uses unknown animation "${s.anim}"`);
    let cancels = 0;
    const cancelStates: number[] = [];
    for (const c of s.cancels ?? []) {
      if (c in CANCEL_BIT) cancels |= CANCEL_BIT[c as keyof typeof CANCEL_BIT];
      else cancelStates.push(resolveState(c, -1, `state "${n}" cancels`));
    }
    const hits = s.hits ? s.hits.map((h, hi) => compileHit(h, `${src} state ${n} hit ${hi}`)) : [compileHit(s.hit, `${src} state ${n}`)];
    const air = s.posture === 'air';
    let activeStart = -1;
    let activeEnd = -1;
    let t = 0;
    for (const fr of anims[anim]!.frames) {
      if (fr.hit.length > 0 || fr.throwBoxes.length > 0) {
        if (activeStart < 0) activeStart = t;
        activeEnd = t + fr.ticks - 1;
      }
      t += fr.ticks;
    }
    return {
      name: n,
      index: MOVE_BASE + i,
      kind: MOVE_KIND[s.kind],
      posture: POSTURE[s.posture],
      anim,
      hits,
      cancels,
      cancelStates,
      chain: [],
      whiffCancel: !!s.whiffCancel,
      jumpCancel: !!s.jumpCancel,
      costRes: s.cost ? resIndex[s.cost.resource] ?? -2 : -1,
      costAmount: s.cost ? s.cost.amount | 0 : 0,
      invulnStart: s.invuln ? s.invuln[0] | 0 : -1,
      invulnEnd: s.invuln ? s.invuln[1] | 0 : -1,
      armorHits: (s.armorHits ?? 0) | 0,
      physics: s.physics === 'air' ? 1 : s.physics === 'keep' ? 2 : air ? 1 : 0,
      friction: toFP(s.friction ?? 0.25),
      gravity: s.gravity !== undefined ? toFP(s.gravity) : -1,
      landing: CS.LAND,
      next: air ? CS.JUMP : s.posture === 'crouch' ? CS.CROUCH : CS.IDLE,
      onGuardPoint: -1,
      throwDef: s.throw
        ? {
            techWindow: s.throw.techWindow | 0,
            damage: s.throw.damage | 0,
            launch: s.throw.launch ? [toFP(s.throw.launch[0]), toFP(s.throw.launch[1])] : [toFP(2.5), toFP(3)],
            holdFrames: (s.throw.holdFrames ?? 20) | 0,
            backThrow: s.throw.direction === 'back',
          }
        : null,
      afterimage: !!s.afterimage,
      superFreeze: (s.superFreeze ?? 0) | 0,
      requiresAwakening: !!s.requiresAwakening,
      activeStart,
      activeEnd,
    };
  });
  // Second pass: cross references.
  stateNames.forEach((n, i) => {
    const s = def.states[n] as MoveStateJson;
    const st = states[i]!;
    if (st.costRes === -2) throw new DataError(src, `state "${n}" costs unknown resource "${s.cost!.resource}"`);
    st.chain = (s.chain ?? []).map((c) => resolveState(c, -1, `state "${n}" chain`));
    st.landing = resolveState(s.landing, CS.LAND, `state "${n}" landing`);
    st.next = resolveState(s.next, st.next, `state "${n}" next`);
    st.onGuardPoint = s.onGuardPoint ? resolveState(s.onGuardPoint, -1, `state "${n}" onGuardPoint`) : -1;
  });

  // Commands
  const commands: CCommand[] = def.commands.map((c, order) => {
    const st = stateIndex[c.state];
    if (st === undefined) throw new DataError(src, `command "${c.name}" targets unknown state "${c.state}"`);
    let parsed;
    try {
      parsed = parseCommandInput(c.input);
    } catch (e) {
      throw new DataError(src, `command "${c.name}": ${(e as Error).message}`);
    }
    const sdef = def.states[c.state]!;
    const base = KIND_PRIORITY[sdef.kind] ?? 10;
    const priority = c.priority ?? base * 100 + parsed.motion.length * 10 + (parsed.charge ? 15 : 0) + (parsed.held ? 5 : 0) - order * 0;
    return {
      name: c.name,
      motion: parsed.motion,
      charge: parsed.charge,
      held: parsed.held,
      buttons: parsed.buttons,
      air: parsed.air || sdef.posture === 'air',
      state: st,
      priority,
      requiresAwakening: !!(c.requiresAwakening || sdef.requiresAwakening),
      directional: parsed.directional,
    };
  });
  // Stable sort by priority (desc).
  const ordered = commands.map((c, i) => ({ c, i })).sort((a, b) => b.c.priority - a.c.priority || a.i - b.i).map((x) => x.c);

  // Awakening
  let awakening: CAwakening | null = null;
  if (def.awakening) {
    const a = def.awakening;
    const t = a.trigger;
    let triggerRes = -1;
    let triggerAmount = 0;
    if (t.type === 'meter' || t.type === 'stacks') {
      triggerRes = resIndex[t.resource] ?? -1;
      if (triggerRes < 0) throw new DataError(src, `awakening trigger uses unknown resource "${t.resource}"`);
      triggerAmount = t.type === 'meter' ? t.cost : t.amount;
    } else {
      triggerAmount = t.thresholdPercent;
    }
    if (!def.palettes.some((p) => p.id === a.palette)) throw new DataError(src, `awakening palette "${a.palette}" not found`);
    const stateOverride = states.map(() => -1);
    for (const [from, to] of Object.entries(a.stateOverrides ?? {})) {
      const fi = stateIndex[from];
      const ti = stateIndex[to];
      if (fi === undefined || ti === undefined) throw new DataError(src, `awakening override ${from}->${to} references unknown state`);
      stateOverride[fi - MOVE_BASE] = ti;
    }
    awakening = {
      name: a.name,
      description: a.description,
      mode: a.mode,
      triggerType: t.type,
      triggerRes,
      triggerAmount,
      duration: a.durationFrames | 0,
      palette: a.palette,
      stats: compileStats({ ...def.stats, ...(a.statOverrides ?? {}) } as StatsJson, resIndex, src),
      damage: toPermille(a.damageMultiplier ?? 1),
      meterGain: toPermille(a.meterGainMultiplier ?? 1),
      stateOverride,
      superFreeze: (a.superFreeze ?? 40) | 0,
      invuln: (a.invulnFrames ?? 30) | 0,
      auraColor: a.auraColor ?? '#ffd34d',
    };
  }

  return {
    id: def.id,
    name: def.name,
    title: def.title ?? '',
    description: def.description ?? '',
    groups: def.groups,
    lockedByDefault: !!def.lockedByDefault,
    unlockCost: (def.unlockCost ?? 0) | 0,
    radar: def.radar ?? { power: 3, speed: 3, range: 3, defense: 3, technique: 3 },
    stats,
    awakening,
    resources,
    meterRes,
    anims,
    animIndex,
    states,
    stateIndex,
    commands: ordered,
    projectiles,
    projIndex,
    palettes: def.palettes,
    sprite: def.sprite,
    coreAnims,
    cpu: def.cpu,
    source: def,
    origin,
  };
}
