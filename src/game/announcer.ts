/**
 * Match commentary from the announcer: a young dragon who is very, very
 * excited about pony fights. Turns de-duplicated simulation events into
 * lines for AudioManager.say(). Presentation only (Math.random is fine here).
 */
import type { AudioManager } from '../engine/audio/audioManager';
import type { CompiledCharacter, SimEvent, WorldState } from '../engine/sim/types';

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five'];

export const LINES = {
  title: 'My Little Beatdown!',
  select: ['Choose your pony!', 'Pick your pony!'],
  fight: ['Fight!', 'Hooves up!', "Let's go!"],
  ko: 'K.O.!',
  doubleKo: 'Double K.O.!',
  perfect: 'Perfect!',
  timeover: "Time's up!",
  draw: 'Draw!',
  awaken: ['Whoa, awesome!', 'No way!', 'Friendship power!'],
  spikeWins: "Spike wins! ... Wait, that's me!",
  out: ['is out!', 'is down!'],
  tag: ['Tag!', 'Switch!', 'Fresh hooves!'],
  teamWins: ['Team one wins!', 'Team two wins!', 'Team three wins!', 'Team four wins!'],
};

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)]!;
}

/** Pronunciations for character names that the announcer's dictionary may not know. */
export function nameDictionary(chars: readonly CompiledCharacter[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of chars) if (c.announce) out[c.name.toLowerCase().replace(/[^a-z]/g, '')] = c.announce;
  return out;
}

/** The line for a character name: a custom pronunciation becomes a single dictionary word. */
function nameText(c: CompiledCharacter): string {
  return c.announce ? c.name.toLowerCase().replace(/[^a-z]/g, '') : c.name;
}

/** One line of on-screen text for the announcer (accessibility captions). */
export interface Caption {
  text: string;
  /** Frames left on screen. */
  ttl: number;
}

const CAPTION_FRAMES = 150;

export class Announcer {
  /** Newest last; the scene draws them and calls tick() once per frame. */
  readonly captions: Caption[] = [];
  private extra: Record<string, string>;
  private lastAwaken = -9999;
  private lastTag = -9999;

  constructor(
    private readonly audio: AudioManager,
    private readonly chars: readonly CompiledCharacter[],
    private readonly roundsToWin: number,
    private readonly teamsMode = false,
  ) {
    this.extra = nameDictionary(chars);
  }

  /** Speak a line and caption it (`shown` when the spoken text uses a pronunciation). */
  private line(text: string, opts: { queue?: boolean; ifIdle?: boolean } = {}, shown = text): void {
    this.audio.say(text, { ...opts, extra: this.extra });
    if (this.captions.at(-1)?.text === shown) return;
    this.captions.push({ text: shown, ttl: CAPTION_FRAMES });
    if (this.captions.length > 2) this.captions.shift();
  }

  tick(): void {
    for (const c of this.captions) c.ttl--;
    while (this.captions.length && this.captions[0]!.ttl <= 0) this.captions.shift();
  }

  /** Drop captions (replay seek). */
  clear(): void {
    this.captions.length = 0;
  }

  handle(events: readonly SimEvent[], w: WorldState): void {
    const roundOver = events.some((e) => e.kind === 'round' && e.id === 'ko');
    for (const e of events) {
      if (e.kind === 'round') this.round(e, w);
      else if (e.kind === 'elim' && !roundOver) {
        const c = this.chars[e.entity];
        if (c) {
          const l = pick(LINES.out);
          this.line(`${nameText(c)} ${l}`, {}, `${c.name} ${l}`);
        }
      } else if (e.kind === 'tag' && e.id === 'in' && e.frame - this.lastTag > 240) {
        this.lastTag = e.frame;
        this.line(pick(LINES.tag), { ifIdle: true });
      }
      else if (e.kind === 'awaken' && e.id === 'start' && e.frame - this.lastAwaken > 300) {
        this.lastAwaken = e.frame;
        this.line(pick(LINES.awaken), { ifIdle: true });
      }
    }
  }

  private round(e: SimEvent, w: WorldState): void {
    const say = (text: string, queue = false, shown = text) => this.line(text, { queue }, shown);
    switch (e.id) {
      case 'intro': {
        const last = this.roundsToWin - 1;
        const final = this.roundsToWin > 1 && w.fighters.every((f) => f.roundWins === last) && e.param > 1;
        say(final ? 'Final round!' : `Round ${NUMBERS[e.param] ?? e.param}!`);
        break;
      }
      case 'fight':
        say(pick(LINES.fight));
        break;
      case 'ko':
        if (e.param < 0) {
          say(LINES.doubleKo);
          break;
        }
        say(LINES.ko);
        if (w.fighters.filter((f) => f.team === e.param).every((f) => f.hp >= this.chars[f.slot]!.stats.maxHp)) say(LINES.perfect, true);
        break;
      case 'timeover':
        say(LINES.timeover);
        break;
      case 'winner':
        if (e.param < 0) say(LINES.draw, true);
        break;
      case 'match_end': {
        const team = w.fighters.filter((f) => f.team === e.param).map((f) => this.chars[f.slot]!);
        if (!team.length) break;
        if (team.length === 1 && team[0]!.id === 'spike') {
          say(LINES.spikeWins, true);
          break;
        }
        if (team.length > 2 || this.teamsMode) {
          say(LINES.teamWins[e.param] ?? LINES.teamWins[0]!, true);
          break;
        }
        const names = [...new Set(team.map(nameText))];
        const shown = [...new Set(team.map((c) => c.name))];
        const verb = names.length > 1 ? 'win' : 'wins';
        say(`${names.join(', and ')} ${verb}!`, true, `${shown.join(' and ')} ${verb}!`);
        break;
      }
      default:
        break;
    }
  }
}
