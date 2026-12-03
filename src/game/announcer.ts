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

export class Announcer {
  private extra: Record<string, string>;
  private lastAwaken = -9999;

  constructor(
    private readonly audio: AudioManager,
    private readonly chars: readonly CompiledCharacter[],
    private readonly roundsToWin: number,
  ) {
    this.extra = nameDictionary(chars);
  }

  handle(events: readonly SimEvent[], w: WorldState): void {
    for (const e of events) {
      if (e.kind === 'round') this.round(e, w);
      else if (e.kind === 'awaken' && e.id === 'start' && e.frame - this.lastAwaken > 300) {
        this.lastAwaken = e.frame;
        this.audio.say(pick(LINES.awaken), { ifIdle: true });
      }
    }
  }

  private round(e: SimEvent, w: WorldState): void {
    const say = (text: string, queue = false) => this.audio.say(text, { queue, extra: this.extra });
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
        const names = [...new Set(team.map(nameText))];
        say(`${names.join(', and ')} ${names.length > 1 ? 'win' : 'wins'}!`, true);
        break;
      }
      default:
        break;
    }
  }
}
