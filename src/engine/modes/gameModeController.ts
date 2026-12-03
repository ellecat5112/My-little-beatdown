/**
 * GameModeController: turns a chosen mode into a sequence of flow steps
 * (dialogue -> match -> results -> next ...). It knows the rules of each
 * mode; scenes only render the current step and report outcomes back.
 *
 *   versus    one match (P1 vs P2, P1 vs CPU, CPU vs CPU), rematch loop
 *   training  endless match with training flags, no payouts
 *   arcade    ladder from arcade_ladders.json, continue on loss, clear reward
 *   story     chapters from story_campaign.json: beats -> fight -> beats
 *   netTest   rollback & latency tester (two in-process peers)
 *   online / spectate  room matches; run by the online scenes, not this class
 */
import type { ContentRegistry } from '../data/registry';
import type { EconomyManager, MatchSummary, RewardLine } from '../economy/economy';
import type { LatencyProfile } from '../net/transport';
import { PHASE, type CompiledCharacter, type MatchRules, type SimEvent, type WorldState } from '../sim/types';
import type { MatchSetup } from './matchFactory';
import type { MatchModifiers, PlayerSource } from './matchDriver';

export type ModeId = 'versus' | 'training' | 'arcade' | 'story' | 'netTest' | 'online' | 'spectate';

export interface Beat {
  speaker: string;
  text: string;
  portrait?: string;
}

export interface MatchRequest {
  mode: ModeId;
  setup: MatchSetup;
  sources: PlayerSource[];
  label: string;
  modifiers?: MatchModifiers;
  latency?: LatencyProfile;
  inputDelay?: number;
  /** Shown during intro, e.g. an arcade rival callout. */
  callout?: string;
}

export type FlowStep =
  | { kind: 'dialogue'; title: string; beats: Beat[] }
  | { kind: 'match'; request: MatchRequest }
  | { kind: 'results'; won: boolean; lines: RewardLine[]; total: number; title: string; canRetry: boolean; extra: string[] }
  | { kind: 'done'; message: string };

export interface MatchOutcome {
  winnerTeam: number;
  summary: Omit<MatchSummary, 'mode' | 'won' | 'vsCpu' | 'playerCharacter'>;
}

export interface VersusOptions {
  characters: string[];
  palettes: string[];
  stage: string;
  /** One per controller: per fighter, or per team in tag. */
  sources: PlayerSource[];
  /** Party battles: ffa / teams / tag (default versus). */
  rules?: MatchRules;
  roundsToWin: number;
  roundSeconds: number;
  competitive: boolean;
  seed: number;
}

/** Collects per-match stats from events for the economy summary. */
export class MatchStatsTracker {
  awakenings = [0, 0];
  transitions = 0;
  perfectRounds = [0, 0];
  maxCombo = [0, 0];
  private lastRoundSeen = 0;

  feed(e: SimEvent): void {
    if (e.kind === 'awaken' && e.id === 'start' && e.entity >= 0) this.awakenings[e.entity] = (this.awakenings[e.entity] ?? 0) + 1;
    if (e.kind === 'transition' && e.id !== 'arrive') this.transitions++;
  }

  observe(w: WorldState, maxHp: number[]): void {
    for (const f of w.fighters) if (f.lastHitBy >= 0) this.maxCombo[f.lastHitBy] = Math.max(this.maxCombo[f.lastHitBy] ?? 0, f.comboHits);
    if ((w.phase === PHASE.ROUND_END || w.phase === PHASE.MATCH_END) && this.lastRoundSeen !== w.round) {
      this.lastRoundSeen = w.round;
      const winner = w.fighters.find((f) => f.team === w.roundWinner);
      if (winner && winner.hp >= (maxHp[winner.slot] ?? Infinity)) this.perfectRounds[winner.slot] = (this.perfectRounds[winner.slot] ?? 0) + 1;
    }
  }

  outcomeFor(w: WorldState, slot: number): MatchOutcome {
    const f = w.fighters[slot]!;
    return {
      winnerTeam: w.matchWinner,
      summary: {
        perfectRounds: this.perfectRounds[slot] ?? 0,
        maxCombo: this.maxCombo[slot] ?? 0,
        finishedWithAwakening: f.awakened !== 0,
        awakenings: this.awakenings[slot] ?? 0,
        transitions: this.transitions,
      },
    };
  }
}

export class GameModeController {
  mode: ModeId | null = null;
  private steps: FlowStep[] = [];
  private cursor = 0;
  /** Last versus/training options (used to rebuild the character select). */
  versusOptions: VersusOptions | null = null;
  private arcade: { ladderId: string; index: number; player: string; palette: string; continues: number } | null = null;
  private story: { chapterId: string } | null = null;
  private lastRequest: MatchRequest | null = null;

  constructor(private readonly registry: ContentRegistry, private readonly economy: EconomyManager) {}

  get current(): FlowStep | null {
    return this.steps[this.cursor] ?? null;
  }

  private set(steps: FlowStep[]): FlowStep {
    this.steps = steps;
    this.cursor = 0;
    return this.steps[0]!;
  }

  private char(id: string): CompiledCharacter {
    const c = this.registry.characters.get(id);
    if (!c) throw new Error(`Unknown character ${id}`);
    return c;
  }

  // ----------------------------------------------------------- versus

  startVersus(o: VersusOptions, mode: 'versus' | 'training' | 'netTest' = 'versus', extra: Partial<MatchRequest> = {}): FlowStep {
    this.mode = mode;
    this.versusOptions = o;
    const label = mode === 'training' ? 'TRAINING' : mode === 'netTest' ? 'ROLLBACK TEST' : o.rules && o.rules !== 'versus' ? RULE_LABELS[o.rules] : sourcesLabel(o.sources);
    const req: MatchRequest = {
      mode,
      setup: {
        characters: [...o.characters],
        palettes: [...o.palettes],
        stage: o.stage,
        seed: o.seed,
        roundsToWin: o.roundsToWin,
        roundSeconds: mode === 'training' ? 0 : o.roundSeconds,
        competitive: o.competitive,
        rules: o.rules,
      },
      sources: [...o.sources],
      label,
      ...extra,
    };
    this.lastRequest = req;
    return this.set([{ kind: 'match', request: req }]);
  }

  // ----------------------------------------------------------- arcade

  startArcade(ladderId: string, player: string, palette: string): FlowStep {
    const ladder = this.registry.arcadeLadders.get(ladderId);
    if (!ladder) throw new Error(`Unknown ladder ${ladderId}`);
    this.mode = 'arcade';
    this.arcade = { ladderId, index: 0, player, palette, continues: 0 };
    return this.set(this.arcadeStageSteps());
  }

  private arcadeStageSteps(): FlowStep[] {
    const a = this.arcade!;
    const ladder = this.registry.arcadeLadders.get(a.ladderId)!;
    const st = ladder.stages[a.index]!;
    const opp = this.char(st.opponent);
    const mods = st.modifiers as { opponentAwakened?: boolean; startingMeter?: number } | undefined;
    const req: MatchRequest = {
      mode: 'arcade',
      setup: {
        characters: [a.player, st.opponent],
        palettes: [a.palette, st.palette ?? opp.palettes[0]!.id],
        stage: st.stage,
        seed: (Date.now() & 0x7fffffff) ^ (a.index * 7919),
        roundsToWin: 2,
        roundSeconds: 99,
        competitive: false,
      },
      sources: [{ kind: 'local', device: 0 }, { kind: 'cpu', difficulty: st.difficulty }],
      label: `${ladder.name.toUpperCase()} ${a.index + 1}/${ladder.stages.length}`,
      modifiers: {
        awakened: mods?.opponentAwakened ? [1] : undefined,
        startingMeter: mods?.startingMeter !== undefined ? [0, mods.startingMeter] : undefined,
      },
      callout: st.rivalCallout,
    };
    this.lastRequest = req;
    const steps: FlowStep[] = [];
    if (st.rivalCallout) steps.push({ kind: 'dialogue', title: `VS ${opp.name}`, beats: [{ speaker: opp.name, text: st.rivalCallout }] });
    steps.push({ kind: 'match', request: req });
    return steps;
  }

  // ------------------------------------------------------------ story

  /** Chapters available to play (requirements met), in file order. */
  storyAvailable(): string[] {
    const done = new Set(this.economy.profile.story.completed);
    return [...this.registry.storyChapters.values()].filter((c) => (c.requires ?? []).every((r) => done.has(r))).map((c) => c.id);
  }

  startStory(chapterId: string): FlowStep {
    const ch = this.registry.storyChapters.get(chapterId);
    if (!ch) throw new Error(`Unknown chapter ${chapterId}`);
    this.mode = 'story';
    this.story = { chapterId };
    this.economy.profile.story.current = chapterId;
    const steps: FlowStep[] = [];
    if (ch.beatsBefore?.length) steps.push({ kind: 'dialogue', title: ch.title, beats: ch.beatsBefore });
    if (ch.fight) {
      const p = this.char(ch.fight.player);
      const o = this.char(ch.fight.opponent);
      const m = ch.fight.modifiers ?? {};
      const req: MatchRequest = {
        mode: 'story',
        setup: {
          characters: [ch.fight.player, ch.fight.opponent],
          palettes: [ch.fight.playerPalette ?? p.palettes[0]!.id, ch.fight.opponentPalette ?? o.palettes[0]!.id],
          stage: ch.fight.stage,
          seed: Date.now() & 0x7fffffff,
          roundsToWin: 2,
          roundSeconds: 99,
          competitive: false,
        },
        sources: [{ kind: 'local', device: 0 }, { kind: 'cpu', difficulty: ch.fight.difficulty }],
        label: ch.title.toUpperCase(),
        modifiers: {
          startingMeter: m.startingMeter !== undefined ? [m.startingMeter, 0] : undefined,
          awakened: m.opponentAwakened ? [1] : undefined,
        },
      };
      this.lastRequest = req;
      steps.push({ kind: 'match', request: req });
    } else {
      steps.push(...this.storyFinishSteps());
    }
    return this.set(steps);
  }

  private storyFinishSteps(): FlowStep[] {
    const ch = this.registry.storyChapters.get(this.story!.chapterId)!;
    const steps: FlowStep[] = [];
    if (ch.beatsAfter?.length) steps.push({ kind: 'dialogue', title: ch.title, beats: ch.beatsAfter });
    return steps;
  }

  // ------------------------------------------------------- progression

  /** Dialogue step finished. */
  next(): FlowStep | null {
    this.cursor++;
    return this.current;
  }

  /** Called by the match scene when a match ends (not for training). */
  reportMatch(outcome: MatchOutcome, playerSlot = 0): FlowStep {
    const req = this.lastRequest!;
    const won = outcome.winnerTeam === playerSlot;
    const vsCpu = req.sources.some((s) => s.kind === 'cpu');
    const summary: MatchSummary = {
      ...outcome.summary,
      mode: req.mode === 'netTest' || req.mode === 'spectate' ? 'online' : req.mode,
      won,
      vsCpu,
      playerCharacter: req.setup.characters[playerSlot] ?? null,
    };
    const cpuOnly = req.sources.every((s) => s.kind === 'cpu');
    const award = cpuOnly || req.mode === 'netTest' ? { lines: [], total: 0 } : this.economy.awardMatch(summary);
    const extra: string[] = [];
    let after: FlowStep[] = [];
    let canRetry = true;
    let title = won ? 'VICTORY' : 'DEFEAT';
    // Only "VICTORY/DEFEAT" when exactly one human (slot 0) is playing.
    const oneHuman = req.sources[0]?.kind === 'local' && req.sources.slice(1).every((s) => s.kind !== 'local');
    const teamRules = req.setup.rules === 'teams' || req.setup.rules === 'tag';
    if (!oneHuman) title = outcome.winnerTeam < 0 ? 'DRAW' : `${teamRules ? 'TEAM ' : 'P'}${outcome.winnerTeam + 1} WINS`;
    else if (outcome.winnerTeam < 0) title = 'DRAW';

    if (this.mode === 'arcade' && this.arcade) {
      const ladder = this.registry.arcadeLadders.get(this.arcade.ladderId)!;
      if (won) {
        this.arcade.index++;
        canRetry = false;
        if (this.arcade.index >= ladder.stages.length) {
          title = 'ARCADE CLEAR!';
          const r = this.registry.economy.rewards.arcadeClear;
          const v = this.economy.earn(r, `arcade clear ${ladder.id}`);
          award.lines.push({ label: 'Arcade clear', amount: v });
          award.total += v;
          if (ladder.clearReward) extra.push(this.economy.grant(ladder.clearReward, `arcade ${ladder.id}`));
          const rec = (this.economy.profile.arcade[ladder.id] ??= { clears: 0, bestScore: 0, bestRank: '-' });
          rec.clears++;
          this.economy.bumpStat('arcadeClears', 1);
          after = [{ kind: 'done', message: 'Arcade cleared' }];
        } else {
          after = this.arcadeStageSteps();
        }
      } else {
        this.arcade.continues++;
        extra.push('Continue? (retry this stage)');
      }
    } else if (this.mode === 'story' && this.story) {
      const ch = this.registry.storyChapters.get(this.story.chapterId)!;
      if (won) {
        canRetry = false;
        const p = this.economy.profile.story;
        if (!p.completed.includes(ch.id)) {
          p.completed.push(ch.id);
          const r = this.registry.economy.rewards.storyChapter;
          const v = this.economy.earn(r, `story ${ch.id}`);
          award.lines.push({ label: 'Chapter complete', amount: v });
          award.total += v;
          if (ch.reward) extra.push(this.economy.grant(ch.reward, `story ${ch.id}`));
          this.economy.bumpStat('storyChapters', 1);
        }
        title = 'CHAPTER CLEAR';
        after = [...this.storyFinishSteps(), { kind: 'done', message: ch.next?.length ? `Next: ${ch.next.join(' / ')}` : 'Story complete' }];
      }
    }
    const results: FlowStep = { kind: 'results', won, lines: award.lines, total: award.total, title, canRetry, extra };
    this.steps = [results, ...after];
    this.cursor = 0;
    return results;
  }

  /** Retry the last match (versus rematch / arcade continue / story retry). */
  retry(): FlowStep {
    const req = this.lastRequest!;
    const again: MatchRequest = { ...req, setup: { ...req.setup, seed: (req.setup.seed * 1103515245 + 12345) & 0x7fffffff } };
    this.lastRequest = again;
    return this.set([{ kind: 'match', request: again }]);
  }

  get request(): MatchRequest | null {
    return this.lastRequest;
  }

  end(): void {
    this.mode = null;
    this.steps = [];
    this.cursor = 0;
    this.arcade = null;
    this.story = null;
  }
}

export const RULE_LABELS: Record<MatchRules, string> = { versus: 'VERSUS', ffa: 'FREE-FOR-ALL', teams: 'TEAM BATTLE 2V2', tag: 'TAG BATTLE 2V2' };

function sourcesLabel(s: PlayerSource[]): string {
  const n = (p: PlayerSource) => (p.kind === 'cpu' ? 'CPU' : p.kind === 'dummy' ? 'DUMMY' : `P${p.device + 1}`);
  return s.map(n).join(' VS ');
}
