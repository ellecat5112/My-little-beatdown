/**
 * Builds the immutable MatchContext for a match: compiled characters per
 * slot, stage, rules, type-advantage table and bound addon sim hooks.
 * Everything a peer needs to agree on is derived from MatchSetup.
 */
import type { ContentRegistry } from '../data/registry';
import type { HookRegistry } from '../addons/hooks';
import type { AdvantageMods, CompiledCharacter, MatchContext, MatchRules } from '../sim/types';

export interface MatchSetup {
  characters: string[];
  palettes?: string[];
  stage: string;
  seed: number;
  roundsToWin: number;
  /** 0 = no timer. */
  roundSeconds: number;
  /** Competitive / Neutral mode: disables group/type advantages. */
  competitive: boolean;
  teams?: number[];
  introFrames?: number;
  /** Defaults to 'versus' for two fighters and 'ffa' for more. */
  rules?: MatchRules;
  /** Fighter slot -> controller index. Defaults: one controller per fighter, or per team in tag. */
  controls?: number[];
}

/** Team per fighter for a rule set (teams/tag pair fighters 0+1 vs 2+3, or alternate when given). */
export function defaultTeams(rules: MatchRules, n: number): number[] {
  if (rules === 'teams' || rules === 'tag') return Array.from({ length: n }, (_, i) => (i < Math.ceil(n / 2) ? 0 : 1));
  return Array.from({ length: n }, (_, i) => i);
}

/** Controller per fighter: tag teams share their team's controller, everyone else has their own. */
export function defaultControls(rules: MatchRules, teams: readonly number[]): number[] {
  return rules === 'tag' ? teams.map((t) => t) : teams.map((_, i) => i);
}

/** How many input streams a match takes (players + CPUs). */
export function controllerCount(ctx: MatchContext): number {
  return Math.max(...ctx.config.controls) + 1;
}

/** A mimic fighting as `target`: the target's whole kit and look, the mimic's own name. */
export function mimicOf(mimic: CompiledCharacter, target: CompiledCharacter): CompiledCharacter {
  return { ...target, name: mimic.name, title: `as ${target.name}`, mimic: true, mimicOf: target.id, origin: mimic.origin };
}

export function createMatchContext(registry: ContentRegistry, hooks: HookRegistry, setup: MatchSetup): MatchContext {
  const chars = setup.characters.map((id) => {
    const c = registry.characters.get(id);
    if (!c) throw new Error(`Unknown character "${id}"`);
    return c;
  });
  const stage = registry.stages.get(setup.stage);
  if (!stage) throw new Error(`Unknown stage "${setup.stage}"`);
  const rules: MatchRules = setup.rules ?? (chars.length > 2 ? 'ffa' : 'versus');
  const teams = setup.teams ?? defaultTeams(rules, chars.length);
  // Mimics become a copy of the first opponent that isn't a mimic (deterministic, so online peers agree).
  const own = chars.slice();
  own.forEach((c, i) => {
    if (!c.mimic) return;
    const target = own.find((o, j) => j !== i && !o.mimic && teams[j] !== teams[i]);
    if (target) chars[i] = mimicOf(c, target);
  });
  const controls = setup.controls ?? defaultControls(rules, teams);
  const advantage: AdvantageMods[][] = chars.map((a) => chars.map((d) => registry.matchups.resolve(a.groups, d.groups, setup.competitive)));
  return {
    chars,
    stage,
    config: {
      rules,
      controls,
      seed: setup.seed | 0,
      roundsToWin: Math.max(1, setup.roundsToWin | 0),
      roundSeconds: Math.max(0, setup.roundSeconds | 0),
      competitive: setup.competitive,
      teams,
      introFrames: setup.introFrames ?? 90,
    },
    advantage,
    hooks: hooks.buildSimHooks(chars),
  };
}
