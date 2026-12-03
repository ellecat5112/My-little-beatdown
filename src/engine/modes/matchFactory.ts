/**
 * Builds the immutable MatchContext for a match: compiled characters per
 * slot, stage, rules, type-advantage table and bound addon sim hooks.
 * Everything a peer needs to agree on is derived from MatchSetup.
 */
import type { ContentRegistry } from '../data/registry';
import type { HookRegistry } from '../addons/hooks';
import type { AdvantageMods, MatchContext } from '../sim/types';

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
}

export function createMatchContext(registry: ContentRegistry, hooks: HookRegistry, setup: MatchSetup): MatchContext {
  const chars = setup.characters.map((id) => {
    const c = registry.characters.get(id);
    if (!c) throw new Error(`Unknown character "${id}"`);
    return c;
  });
  const stage = registry.stages.get(setup.stage);
  if (!stage) throw new Error(`Unknown stage "${setup.stage}"`);
  const advantage: AdvantageMods[][] = chars.map((a) => chars.map((d) => registry.matchups.resolve(a.groups, d.groups, setup.competitive)));
  return {
    chars,
    stage,
    config: {
      seed: setup.seed | 0,
      roundsToWin: Math.max(1, setup.roundsToWin | 0),
      roundSeconds: Math.max(0, setup.roundSeconds | 0),
      competitive: setup.competitive,
      teams: setup.teams ?? chars.map((_, i) => i),
      introFrames: setup.introFrames ?? 90,
    },
    advantage,
    hooks: hooks.buildSimHooks(chars),
  };
}
