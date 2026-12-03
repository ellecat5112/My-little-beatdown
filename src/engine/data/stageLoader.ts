/** Stage loader: compiles stage JSON (layouts, hazards, interactables, transitions). */
import { toFP } from '../core/fixed';
import type { HitJson, StageJson } from './schema';
import { GUARD, type CHit, type CompiledStage, type CLayout } from '../sim/types';
import { box, DataError } from './characterLoader';

function hazardHit(h: HitJson): CHit {
  return {
    damage: h.damage | 0,
    chip: (h.chip ?? Math.floor(h.damage / 6)) | 0,
    minDamage: 0,
    hitstun: h.hitstun | 0,
    blockstun: h.blockstun | 0,
    hitstop: (h.hitstop ?? 8) | 0,
    guard: GUARD[h.guard ?? 'mid'],
    pushback: toFP(h.pushback ?? 3),
    launch: h.launch ? [toFP(h.launch[0]), toFP(h.launch[1])] : null,
    airLaunch: h.airLaunch ? [toFP(h.airLaunch[0]), toFP(h.airLaunch[1])] : null,
    knockdown: h.knockdown === 'hard' ? 2 : h.knockdown === 'soft' ? 1 : 0,
    groundBounce: !!h.groundBounce,
    wallBounce: !!h.wallBounce,
    otg: !!h.otg,
    juggleCost: (h.juggleCost ?? 0) | 0,
    meterGain: 0,
    spark: h.spark ?? 'heavy',
    sfx: h.sfx ?? 'hazard_hit',
    shake: (h.shake ?? 4) | 0,
    airUnblockable: !!h.airUnblockable,
  };
}

export function compileStage(raw: StageJson, origin: string | null = null): CompiledStage {
  const src = `stage:${raw?.id ?? '?'}`;
  if (!raw || raw.schema !== 'mlb.stage/1') throw new DataError(src, 'schema must be "mlb.stage/1"');
  if (!Array.isArray(raw.layouts) || raw.layouts.length === 0) throw new DataError(src, 'stage needs at least one layout');
  const layoutIndex: Record<string, number> = {};
  raw.layouts.forEach((l, i) => (layoutIndex[l.id] = i));
  if (layoutIndex[raw.initialLayout] === undefined) throw new DataError(src, `initialLayout "${raw.initialLayout}" not found`);

  const layouts: CLayout[] = raw.layouts.map((l) => {
    if (typeof l.width !== 'number' || l.width < 384) throw new DataError(src, `layout "${l.id}" width must be >= 384`);
    return {
      id: l.id,
      name: l.name,
      width: l.width | 0,
      halfWidth: toFP(l.width / 2),
      groundY: l.groundY | 0,
      layers: l.layers ?? [],
      hazards: (l.hazards ?? []).map((h) => ({
        id: h.id,
        name: h.name,
        timed: h.type === 'timed',
        x: toFP(h.x),
        period: Math.max(1, h.period | 0),
        offset: (h.offset ?? 0) | 0,
        radius: toFP(h.radius ?? 40),
        telegraph: h.telegraph | 0,
        active: h.active | 0,
        box: box(h.box),
        hit: hazardHit(h.hit),
        sprites: h.sprites ?? null,
        sfxWarn: h.sfxWarn ?? 'hazard_warn',
        sfxActive: h.sfxActive ?? 'hazard_fire',
        color: h.color ?? '#ffcc33',
      })),
      interactables: (l.interactables ?? []).map((it) => ({
        id: it.id,
        name: it.name,
        x: toFP(it.x),
        y: toFP(it.y ?? 0),
        box: box(it.box),
        zone: box(it.zone),
        hp: it.hp | 0,
        action: it.action,
        meterCost: (it.meterCost ?? 0) | 0,
        hit: hazardHit(it.hit ?? { damage: 70, hitstun: 24, blockstun: 14, launch: [2, 4], knockdown: 'soft' }),
        respawn: (it.respawn ?? 0) | 0,
        color: it.color ?? '#a0703c',
        look: it.look ?? 'block',
      })),
      transitions: (l.transitions ?? []).map((t) => {
        const to = layoutIndex[t.toLayout];
        if (to === undefined) throw new DataError(src, `transition "${t.id}" targets unknown layout "${t.toLayout}"`);
        return {
          id: t.id,
          side: t.side === 'left' ? -1 : 1,
          toLayout: to,
          minSpeed: toFP(t.minSpeed),
          damage: t.damage | 0,
          sequenceFrames: Math.max(30, t.sequenceFrames | 0),
        };
      }),
      music: l.music ?? 'match',
    };
  });

  return {
    id: raw.id,
    name: raw.name,
    description: raw.description ?? '',
    initialLayout: layoutIndex[raw.initialLayout]!,
    layouts,
    startDistance: toFP(raw.startDistance ?? 120),
    source: raw,
    origin,
  };
}
