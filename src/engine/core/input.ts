/**
 * Per-frame input encoding. A frame of input for one player is a single
 * 16-bit integer, so it is trivially cheap to send, predict, compare and log.
 *
 * Directions are ABSOLUTE (screen left/right). The simulation converts them to
 * relative numpad notation (6 = forward) using the fighter's facing.
 */

export const IN_UP = 1 << 0;
export const IN_DOWN = 1 << 1;
export const IN_LEFT = 1 << 2;
export const IN_RIGHT = 1 << 3;
export const IN_LIGHT = 1 << 4;
export const IN_MEDIUM = 1 << 5;
export const IN_HEAVY = 1 << 6;
export const IN_SPECIAL = 1 << 7;
export const IN_INTERACT = 1 << 8;
export const IN_AWAKEN = 1 << 9;
export const IN_START = 1 << 10;

export const DIR_MASK = IN_UP | IN_DOWN | IN_LEFT | IN_RIGHT;
export const BUTTON_MASK = IN_LIGHT | IN_MEDIUM | IN_HEAVY | IN_SPECIAL | IN_INTERACT | IN_AWAKEN;

export type GameAction =
  | 'up' | 'down' | 'left' | 'right'
  | 'light' | 'medium' | 'heavy' | 'special' | 'interact' | 'awaken' | 'start';

export const ACTION_BITS: Record<GameAction, number> = {
  up: IN_UP,
  down: IN_DOWN,
  left: IN_LEFT,
  right: IN_RIGHT,
  light: IN_LIGHT,
  medium: IN_MEDIUM,
  heavy: IN_HEAVY,
  special: IN_SPECIAL,
  interact: IN_INTERACT,
  awaken: IN_AWAKEN,
  start: IN_START,
};

export const GAME_ACTIONS: GameAction[] = [
  'up', 'down', 'left', 'right', 'light', 'medium', 'heavy', 'special', 'interact', 'awaken', 'start',
];

/** Button letters used in command strings: L M H S I A. */
export const BUTTON_LETTERS: Record<string, number> = {
  L: IN_LIGHT,
  M: IN_MEDIUM,
  H: IN_HEAVY,
  S: IN_SPECIAL,
  I: IN_INTERACT,
  A: IN_AWAKEN,
};

/** SOCD cleaning: left+right = neutral, up+down = up. Deterministic. */
export function cleanSocd(input: number): number {
  let v = input;
  if ((v & IN_LEFT) && (v & IN_RIGHT)) v &= ~(IN_LEFT | IN_RIGHT);
  if ((v & IN_UP) && (v & IN_DOWN)) v &= ~IN_DOWN;
  return v;
}

/**
 * Convert absolute directions into numpad notation relative to facing
 * (facing 1 = right). 5 = neutral, 6 = forward, 4 = back, 2 = down, 8 = up.
 */
export function toNumpad(input: number, facing: number): number {
  const v = cleanSocd(input);
  const up = (v & IN_UP) !== 0;
  const down = (v & IN_DOWN) !== 0;
  let fwd = 0;
  if (v & IN_RIGHT) fwd = facing > 0 ? 1 : -1;
  if (v & IN_LEFT) fwd = facing > 0 ? -1 : 1;
  const row = up ? 2 : down ? 0 : 1; // 0 bottom row (1,2,3), 1 middle, 2 top
  const col = fwd + 1; // 0 back, 1 neutral, 2 forward
  return row * 3 + col + 1;
}

export function isBack(numpad: number): boolean {
  return numpad === 1 || numpad === 4 || numpad === 7;
}
export function isForward(numpad: number): boolean {
  return numpad === 3 || numpad === 6 || numpad === 9;
}
export function isDown(numpad: number): boolean {
  return numpad === 1 || numpad === 2 || numpad === 3;
}
export function isUp(numpad: number): boolean {
  return numpad === 7 || numpad === 8 || numpad === 9;
}

/** Compact human-readable rendering for debug overlays and replays. */
export function describeInput(input: number): string {
  const btn = ['L', 'M', 'H', 'S', 'I', 'A'];
  const bits = [IN_LIGHT, IN_MEDIUM, IN_HEAVY, IN_SPECIAL, IN_INTERACT, IN_AWAKEN];
  let s = '';
  for (let i = 0; i < bits.length; i++) if (input & bits[i]!) s += btn[i];
  return s;
}
