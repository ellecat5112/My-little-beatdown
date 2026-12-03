/**
 * "Simple inputs" accessibility assist: one button + a direction performs a
 * special move, so players who cannot (or would rather not) do quarter-circle
 * motions get the full move list.
 *
 *   Special            -> the character's 236S (or first 236 special)
 *   forward + Special  -> first 236 + attack special
 *   back + Special     -> first 214 special
 *   down + Special     -> first 623 special
 *   Special + L/M/H    -> that motion with that attack, when the move exists
 *
 * It works BEFORE the simulation, like a macro: it expands the press into the
 * real motion over a few frames of ordinary inputs. The simulation never knows,
 * so replays, rollback and online play are unaffected and the opponent needs
 * no matching setting. Interact + Special (the tag chord) passes through.
 */
import { IN_DOWN, IN_HEAVY, IN_INTERACT, IN_LEFT, IN_LIGHT, IN_MEDIUM, IN_RIGHT, IN_SPECIAL, IN_UP } from '../core/input';
import type { CCommand } from '../sim/types';

const ATTACKS = [IN_LIGHT, IN_MEDIUM, IN_HEAVY];
const DIRS = IN_UP | IN_DOWN | IN_LEFT | IN_RIGHT;
const OWNED = IN_SPECIAL | IN_LIGHT | IN_MEDIUM | IN_HEAVY;

/** Absolute input bits for a relative numpad direction. */
export function numpadBits(n: number, facing: number): number {
  const fwd = facing > 0 ? IN_RIGHT : IN_LEFT;
  const back = facing > 0 ? IN_LEFT : IN_RIGHT;
  let v = 0;
  if (n <= 3) v |= IN_DOWN;
  if (n >= 7) v |= IN_UP;
  if (n % 3 === 0) v |= fwd;
  if (n % 3 === 1) v |= back;
  return v;
}

function same(motion: readonly number[], want: readonly number[]): boolean {
  return motion.length === want.length && motion.every((d, i) => d === want[i]);
}

export class SimpleInputAssist {
  /** Frames still to send (full input words; the user's other buttons are OR-ed in). */
  private queue: number[] = [];
  private prev = 0;
  /** Buttons held when a macro started: hidden until released, so they can't fire again. */
  private suppress = 0;

  constructor(private readonly commands: readonly CCommand[]) {}

  /** Find a ground command with this motion; prefer the given button. */
  private find(motion: readonly number[], button: number): CCommand | null {
    const list = this.commands.filter((c) => !c.air && !c.charge && same(c.motion, motion) && c.buttons !== 0);
    return list.find((c) => c.buttons === button) ?? list.find((c) => c.buttons !== IN_SPECIAL) ?? list[0] ?? null;
  }

  /** What a fresh Special press (with `raw` held) should become, or null to pass it through. */
  plan(raw: number, facing: number): number[] | null {
    const fwd = facing > 0 ? IN_RIGHT : IN_LEFT;
    const back = facing > 0 ? IN_LEFT : IN_RIGHT;
    const attack = ATTACKS.find((b) => raw & b) ?? 0;
    let motion: number[];
    let prefer: number;
    if (raw & IN_DOWN) motion = [6, 2, 3];
    else if (raw & back) motion = [2, 1, 4];
    else motion = [2, 3, 6];
    if (attack) prefer = attack;
    else if (raw & (IN_DOWN | back | fwd)) prefer = 0;
    else prefer = IN_SPECIAL;
    const cmd = this.find(motion, prefer);
    if (!cmd) return null;
    const frames = cmd.motion.map((n) => numpadBits(n, facing));
    frames[frames.length - 1]! |= cmd.buttons;
    return frames;
  }

  /** Transform one frame of raw input. */
  apply(raw: number, facing: number): number {
    const pressed = raw & ~this.prev;
    this.prev = raw;
    if (!this.queue.length && pressed & IN_SPECIAL && !(raw & IN_INTERACT)) {
      const plan = this.plan(raw, facing);
      if (plan) {
        this.queue = plan;
        this.suppress = raw & OWNED;
      }
    }
    this.suppress &= raw;
    if (!this.queue.length) return raw & ~this.suppress;
    const next = this.queue.shift()!;
    // Keep the buttons the macro doesn't own (Interact, Awaken, Start).
    return next | (raw & ~(DIRS | OWNED));
  }

  /** True while a macro is being sent. */
  get busy(): boolean {
    return this.queue.length > 0;
  }
}
