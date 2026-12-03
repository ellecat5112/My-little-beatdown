/**
 * Input buffer + motion-input recognition (15-frame window).
 *
 * Each fighter keeps a 32-entry ring buffer of encoded frames:
 *   bits 0-3   relative numpad direction (1..9)
 *   bits 4-9   buttons newly PRESSED this frame (L M H S I A)
 *   bits 10-15 buttons HELD this frame
 * When a command fires, the press bits it used are cleared ("consumed") so
 * one press can never trigger two moves.
 */
import { BUTTON_LETTERS, IN_AWAKEN, IN_HEAVY, IN_INTERACT, IN_LIGHT, IN_MEDIUM, IN_SPECIAL, isBack, isDown, toNumpad } from '../core/input';
import type { CCommand, FighterState } from './types';

export const BUF_LEN = 32;
export const MOTION_WINDOW = 15;
export const BUTTON_BUFFER = 4;
export const CHARGE_FRAMES_DEFAULT = 30;

const BTN_ORDER = [IN_LIGHT, IN_MEDIUM, IN_HEAVY, IN_SPECIAL, IN_INTERACT, IN_AWAKEN];

/** Pack absolute button bits (IN_*) into the 6-bit buffer field. */
export function packButtons(input: number): number {
  let b = 0;
  for (let i = 0; i < BTN_ORDER.length; i++) if (input & BTN_ORDER[i]!) b |= 1 << i;
  return b;
}

export function unpackButtons(packed: number): number {
  let v = 0;
  for (let i = 0; i < BTN_ORDER.length; i++) if (packed & (1 << i)) v |= BTN_ORDER[i]!;
  return v;
}

export function bufDir(e: number): number {
  return e & 0xf;
}
export function bufPressed(e: number): number {
  return (e >> 4) & 0x3f;
}
export function bufHeld(e: number): number {
  return (e >> 10) & 0x3f;
}

/** Entry `age` frames ago (0 = this frame). */
export function bufAt(f: FighterState, age: number): number {
  return f.buf[(f.bufHead - age + BUF_LEN * 4) % BUF_LEN]!;
}

/** Record this frame's input (call once per simulated frame per fighter). */
export function pushInput(f: FighterState, input: number): void {
  const dir = toNumpad(input, f.facing);
  const held = packButtons(input);
  const prevHeld = packButtons(f.prevInput);
  const pressed = held & ~prevHeld;
  f.bufHead = (f.bufHead + 1) % BUF_LEN;
  f.buf[f.bufHead] = dir | (pressed << 4) | (held << 10);
  f.prevInput = input;

  // Charge tracking (relative to current facing).
  if (isBack(dir)) {
    f.chargeBack = Math.min(f.chargeBack + 1, 255);
  } else {
    if (f.chargeBack > 0) {
      f.chargeBackLast = f.chargeBack;
      f.chargeBackAge = 0;
    } else if (f.chargeBackAge < 255) f.chargeBackAge++;
    f.chargeBack = 0;
  }
  if (isDown(dir)) {
    f.chargeDown = Math.min(f.chargeDown + 1, 255);
  } else {
    if (f.chargeDown > 0) {
      f.chargeDownLast = f.chargeDown;
      f.chargeDownAge = 0;
    } else if (f.chargeDownAge < 255) f.chargeDownAge++;
    f.chargeDown = 0;
  }
}

export function currentDir(f: FighterState): number {
  return bufDir(bufAt(f, 0));
}

// --------------------------------------------------------------- parsing

export interface ParsedInput {
  motion: number[];
  charge: { dir: 'back' | 'down'; frames: number } | null;
  held: number;
  buttons: number;
  air: boolean;
  directional: boolean;
}

/**
 * Parse a command string.
 *   "236L"   quarter-circle forward + Light
 *   "623H"   dragon punch + Heavy
 *   "[4]6M"  charge back, then forward + Medium (default 30f, "[4:45]6M" for 45f)
 *   "66"     forward double-tap (dash)       "44" back double-tap
 *   "2L"     crouching Light                 "6H" command normal
 *   "j.L"    air Light                       "L+M" simultaneous press
 */
export function parseCommandInput(raw: string): ParsedInput {
  let s = raw.replace(/\s+/g, '');
  let air = false;
  if (s.startsWith('j.')) {
    air = true;
    s = s.slice(2);
  }
  let charge: ParsedInput['charge'] = null;
  const chargeMatch = /^\[([24])(?::(\d+))?\]/.exec(s);
  if (chargeMatch) {
    charge = {
      dir: chargeMatch[1] === '4' ? 'back' : 'down',
      frames: chargeMatch[2] ? parseInt(chargeMatch[2], 10) : CHARGE_FRAMES_DEFAULT,
    };
    s = s.slice(chargeMatch[0].length);
  }
  const digits = /^[1-9]*/.exec(s)![0];
  const rest = s.slice(digits.length);
  let buttons = 0;
  for (const ch of rest.replace(/\+/g, '')) {
    const bit = BUTTON_LETTERS[ch];
    if (bit === undefined) throw new Error(`Unknown button '${ch}' in command "${raw}"`);
    buttons |= bit;
  }
  let motion: number[] = [];
  let held = 0;
  if (charge) {
    motion = digits.split('').map(Number);
  } else if (digits.length === 1) {
    held = Number(digits);
  } else if (digits.length >= 2) {
    const d = digits.split('').map(Number);
    // Double taps ("66", "44", "22") become [d, not-d, d].
    if (d.length === 2 && d[0] === d[1]) motion = [d[0]!, -d[0]!, d[0]!];
    else motion = d;
  }
  if (buttons === 0 && motion.length === 0 && !charge) {
    throw new Error(`Command "${raw}" needs a motion or a button`);
  }
  return { motion, charge, held, buttons, air, directional: buttons === 0 };
}

// -------------------------------------------------------------- matching

function heldMatches(required: number, dir: number): boolean {
  switch (required) {
    case 0: return true;
    case 2: return isDown(dir);
    case 8: return dir === 7 || dir === 8 || dir === 9;
    default: return dir === required;
  }
}

function dirMatches(token: number, dir: number): boolean {
  return token < 0 ? dir !== -token : dir === token;
}

/**
 * Returns the age (frames ago) of the button press that satisfied the
 * command, or -1 when it does not match. For directional-only commands
 * returns 0 on match.
 */
export function matchCommand(f: FighterState, cmd: CCommand): number {
  let pressAge = -1;
  const wanted = cmd.buttons === 0 ? 0 : packButtons(cmd.buttons);
  if (wanted !== 0) {
    for (let age = 0; age < BUTTON_BUFFER; age++) {
      const e = bufAt(f, age);
      const pressed = bufPressed(e);
      const held = bufHeld(e);
      // At least one wanted button newly pressed; the rest held or pressed.
      if ((pressed & wanted) !== 0 && ((pressed | held) & wanted) === wanted) {
        pressAge = age;
        break;
      }
    }
    if (pressAge < 0) return -1;
  } else {
    pressAge = 0;
  }

  if (cmd.held !== 0 && cmd.motion.length === 0) {
    if (!heldMatches(cmd.held, bufDir(bufAt(f, pressAge)))) return -1;
  }

  if (cmd.charge) {
    const last = cmd.charge.dir === 'back' ? f.chargeBackLast : f.chargeDownLast;
    const age = cmd.charge.dir === 'back' ? f.chargeBackAge : f.chargeDownAge;
    const holding = cmd.charge.dir === 'back' ? f.chargeBack : f.chargeDown;
    // The charge must have been released recently (or still held is not enough:
    // the release direction is what follows).
    if (holding > 0 || last < cmd.charge.frames || age > MOTION_WINDOW) return -1;
  }

  if (cmd.motion.length > 0) {
    let ti = cmd.motion.length - 1;
    let age = pressAge;
    const limit = pressAge + MOTION_WINDOW;
    // Directional-only commands must END on a freshly entered direction.
    if (cmd.directional) {
      const now = bufDir(bufAt(f, 0));
      const prev = bufDir(bufAt(f, 1));
      if (now !== cmd.motion[ti] || prev === now) return -1;
    }
    while (ti >= 0 && age <= limit && age < BUF_LEN) {
      if (dirMatches(cmd.motion[ti]!, bufDir(bufAt(f, age)))) ti--;
      else if (ti === cmd.motion.length - 1 && age === pressAge && !cmd.directional) {
        // allow the button to be pressed a frame after the final direction
      }
      age++;
    }
    if (ti >= 0) return -1;
  }
  return pressAge;
}

/** Clear the press bits used by a fired command so they cannot re-trigger. */
export function consumePress(f: FighterState, cmd: CCommand, pressAge: number): void {
  const wanted = packButtons(cmd.buttons);
  for (let age = 0; age <= pressAge + 1 && age < BUF_LEN; age++) {
    const idx = (f.bufHead - age + BUF_LEN * 4) % BUF_LEN;
    const e = f.buf[idx]!;
    f.buf[idx] = e & ~((wanted & 0x3f) << 4);
  }
  if (cmd.directional) {
    // Neutralise the motion so a held direction doesn't re-trigger the dash.
    const idx = (f.bufHead + BUF_LEN * 4) % BUF_LEN;
    f.buf[idx] = (f.buf[idx]! & ~0xf) | 5;
  }
}

/** Last N directions (for the debug overlay), most recent first. */
export function recentDirections(f: FighterState, n: number): Array<{ dir: number; buttons: number }> {
  const out: Array<{ dir: number; buttons: number }> = [];
  for (let age = 0; age < Math.min(n, BUF_LEN); age++) {
    const e = bufAt(f, age);
    out.push({ dir: bufDir(e), buttons: unpackButtons(bufPressed(e)) });
  }
  return out;
}
