/**
 * Hook Registry: the documented extension points addons use to SUPPLEMENT
 * engine behavior without patching core files.
 *
 * Simulation hooks ("sim.*") run inside the deterministic 60 Hz step and must
 * be pure integer functions of their arguments. Presentation hooks (hud.*,
 * economy.*, match.*) run outside the simulation and may do anything.
 */
import type { CompiledCharacter, SimHooks } from '../sim/types';
import { EMPTY_HOOKS } from '../sim/types';

export interface HookContextMap {
  /** Return the new damage (integer). */
  'sim.modifyDamage': {
    damage: number;
    attackerSlot: number;
    defenderSlot: number;
    attackerCharacter: string;
    defenderCharacter: string;
    attackerGroups: string[];
    defenderGroups: string[];
    frame: number;
  };
  'sim.onAwaken': { slot: number; character: string; frame: number };
  'sim.onStageTick': { frame: number; layout: number };
  /** Draw on the 384x216 virtual screen after the HUD. */
  'hud.draw': { g: CanvasRenderingContext2D; width: number; height: number; holiday: unknown | null; frame: number };
  /** Return the new reward amount. */
  'economy.modifyReward': { amount: number; reason: string; playerCharacter: string | null };
  'match.onEnd': { winnerSlot: number; characters: string[]; mode: string };
}

export type HookName = keyof HookContextMap;
export const HOOK_NAMES: HookName[] = ['sim.modifyDamage', 'sim.onAwaken', 'sim.onStageTick', 'hud.draw', 'economy.modifyReward', 'match.onEnd'];

type HookFn<K extends HookName> = (ctx: HookContextMap[K]) => unknown;

interface Entry {
  owner: string;
  fn: (ctx: never) => unknown;
}

export class HookRegistry {
  private readonly entries = new Map<HookName, Entry[]>();
  readonly errors: Array<{ owner: string; hook: string; message: string }> = [];

  on<K extends HookName>(name: K, fn: HookFn<K>, owner: string): void {
    if (!HOOK_NAMES.includes(name)) throw new Error(`Unknown hook "${name}". Valid hooks: ${HOOK_NAMES.join(', ')}`);
    const list = this.entries.get(name) ?? [];
    list.push({ owner, fn: fn as (ctx: never) => unknown });
    this.entries.set(name, list);
  }

  count(name?: HookName): number {
    if (name) return this.entries.get(name)?.length ?? 0;
    let n = 0;
    for (const l of this.entries.values()) n += l.length;
    return n;
  }

  owners(): string[] {
    const s = new Set<string>();
    for (const l of this.entries.values()) for (const e of l) s.add(e.owner);
    return [...s];
  }

  /** Addons that change simulation results; netplay peers must match this. */
  simFingerprint(): string {
    const owners = new Set<string>();
    for (const [name, list] of this.entries) if (name.startsWith('sim.')) for (const e of list) owners.add(e.owner);
    return [...owners].sort().join(',');
  }

  private safe<K extends HookName>(name: K, e: Entry, ctx: HookContextMap[K], fallback: unknown): unknown {
    try {
      return (e.fn as HookFn<K>)(ctx);
    } catch (err) {
      if (this.errors.length < 50) this.errors.push({ owner: e.owner, hook: name, message: (err as Error).message });
      return fallback;
    }
  }

  /** Run a "transform" hook chain (each returns the new value). */
  transform<K extends HookName>(name: K, ctx: HookContextMap[K], key: keyof HookContextMap[K]): number {
    let value = ctx[key] as unknown as number;
    for (const e of this.entries.get(name) ?? []) {
      const r = this.safe(name, e, { ...ctx, [key]: value }, value);
      if (typeof r === 'number' && Number.isFinite(r)) value = r;
    }
    return value;
  }

  /** Run a notification/draw hook chain. */
  emit<K extends HookName>(name: K, ctx: HookContextMap[K]): void {
    for (const e of this.entries.get(name) ?? []) this.safe(name, e, ctx, undefined);
  }

  /** Bind sim hooks to a specific match (resolves character ids/groups once). */
  buildSimHooks(chars: CompiledCharacter[]): SimHooks {
    const hooks = EMPTY_HOOKS();
    if (this.count('sim.modifyDamage') > 0) {
      hooks.modifyDamage.push(({ attacker, defender, damage, world }) =>
        Math.trunc(
          this.transform(
            'sim.modifyDamage',
            {
              damage,
              attackerSlot: attacker.slot,
              defenderSlot: defender.slot,
              attackerCharacter: chars[attacker.slot]!.id,
              defenderCharacter: chars[defender.slot]!.id,
              attackerGroups: chars[attacker.slot]!.groups,
              defenderGroups: chars[defender.slot]!.groups,
              frame: world.frame,
            },
            'damage',
          ),
        ),
      );
    }
    if (this.count('sim.onAwaken') > 0) {
      hooks.onAwaken.push(({ fighter, world }) => this.emit('sim.onAwaken', { slot: fighter.slot, character: chars[fighter.slot]!.id, frame: world.frame }));
    }
    if (this.count('sim.onStageTick') > 0) {
      hooks.onStageTick.push(({ world }) => this.emit('sim.onStageTick', { frame: world.frame, layout: world.stage.layout }));
    }
    return hooks;
  }
}
