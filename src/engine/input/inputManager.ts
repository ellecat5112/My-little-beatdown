/**
 * Keyboard + gamepad input with rebindable actions, analog deadzone and
 * menu-navigation helpers. Produces the 16-bit per-frame input words the
 * simulation consumes. (Device polling is outside the deterministic sim.)
 */
import { ACTION_BITS, GAME_ACTIONS, type GameAction } from '../core/input';
import type { SettingsManager } from '../settings/settings';

export type MenuAction = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'aux' | 'aux2' | 'tabL' | 'tabR' | 'start';

const MENU_KEYS: Record<string, MenuAction> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
  Enter: 'confirm', KeyJ: 'confirm', Space: 'confirm', NumpadEnter: 'confirm',
  Escape: 'back', KeyK: 'back', Backspace: 'back',
  KeyU: 'aux', KeyL: 'aux2', KeyQ: 'tabL', KeyE: 'tabR',
};
// Standard mapping
const MENU_PAD: Record<number, MenuAction> = { 12: 'up', 13: 'down', 14: 'left', 15: 'right', 0: 'confirm', 1: 'back', 2: 'aux', 3: 'aux2', 4: 'tabL', 5: 'tabR', 9: 'start' };

export interface PointerState {
  x: number;
  y: number;
  moved: boolean;
  clicked: boolean;
  rightClicked: boolean;
  wheel: number;
}

export class InputManager {
  private keys = new Set<string>();
  private keyQueue: string[] = [];
  private menuQueue: Array<{ action: MenuAction; player: number }> = [];
  private padPrev: boolean[][] = [];
  private padAxisPrev: number[][] = [];
  /** When set, the next key/button press is captured for rebinding. */
  private captureCb: ((code: string | null, padButton: number | null, padIndex: number) => void) | null = null;
  /** When set, key presses are typed text instead of game/menu input. */
  private textCb: ((key: string, code: string) => void) | null = null;
  readonly pointer: PointerState = { x: -1, y: -1, moved: false, clicked: false, rightClicked: false, wheel: 0 };
  /** Which gamepad index each player uses (-1 = none). Players 3 and 4 are pad-only. */
  padForPlayer: number[] = [0, 1, 2, 3];
  lastDevice: 'keyboard' | 'gamepad' | 'mouse' = 'keyboard';

  constructor(private readonly settings: SettingsManager, target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat && this.captureCb) return;
      if (this.captureCb) {
        e.preventDefault();
        const cb = this.captureCb;
        this.captureCb = null;
        cb(e.code === 'Escape' ? null : e.code, null, -1);
        return;
      }
      if (this.textCb && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        this.textCb(e.key, e.code);
        return;
      }
      if (!e.repeat) this.keyQueue.push(e.code);
      this.keys.add(e.code);
      this.lastDevice = 'keyboard';
      const m = MENU_KEYS[e.code];
      if (m) this.menuQueue.push({ action: m, player: 0 });
      if (e.code.startsWith('F') && e.code.length <= 3) e.preventDefault();
      if (['ArrowUp', 'ArrowDown', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('paste', (e) => {
      if (!this.textCb) return;
      const text = e.clipboardData?.getData('text') ?? '';
      for (const ch of text.replace(/[\r\n]+/g, ' ')) this.textCb(ch, 'Paste');
      e.preventDefault();
    });
    window.addEventListener('blur', () => this.keys.clear());
    target.addEventListener('mousemove', (e) => {
      this.setPointer(target, e);
      this.pointer.moved = true;
      this.lastDevice = 'mouse';
    });
    target.addEventListener('mousedown', (e) => {
      this.setPointer(target, e);
      if (e.button === 0) this.pointer.clicked = true;
      if (e.button === 2) this.pointer.rightClicked = true;
      this.lastDevice = 'mouse';
      target.focus();
    });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    target.addEventListener('wheel', (e) => {
      this.pointer.wheel += Math.sign(e.deltaY);
    }, { passive: true });
  }

  /** Maps client coordinates to the virtual 384x216 screen (set by the renderer). */
  toVirtual: (cx: number, cy: number) => [number, number] = (x, y) => [x, y];

  private setPointer(target: HTMLElement, e: MouseEvent): void {
    const r = target.getBoundingClientRect();
    const [x, y] = this.toVirtual(e.clientX - r.left, e.clientY - r.top);
    this.pointer.x = x;
    this.pointer.y = y;
  }

  /** Begin capturing the next key or pad button (for rebinding). */
  capture(cb: (code: string | null, padButton: number | null, padIndex: number) => void): void {
    this.captureCb = cb;
  }

  get capturing(): boolean {
    return this.captureCb !== null;
  }

  /** Route key presses to a text field (repeats included) until endText(). */
  beginText(cb: (key: string, code: string) => void): void {
    this.textCb = cb;
    this.keys.clear();
    this.menuQueue = [];
    this.keyQueue = [];
  }

  endText(): void {
    this.textCb = null;
  }

  get typing(): boolean {
    return this.textCb !== null;
  }

  private pads(): (Gamepad | null)[] {
    try {
      return navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    } catch {
      return [];
    }
  }

  /** Call once per rendered frame: polls pads, generates menu events. */
  poll(): void {
    const pads = this.pads();
    const dz = this.settings.settings.input.deadzone / 100;
    pads.forEach((pad, pi) => {
      if (!pad) return;
      const prev = this.padPrev[pi] ?? [];
      const now = pad.buttons.map((b) => b.pressed);
      const ax = pad.axes.map((a) => (Math.abs(a) < Math.max(dz, 0.3) ? 0 : Math.sign(a)));
      const axPrev = this.padAxisPrev[pi] ?? [];
      now.forEach((pressed, bi) => {
        if (pressed && !prev[bi]) {
          this.lastDevice = 'gamepad';
          if (this.captureCb) {
            const cb = this.captureCb;
            this.captureCb = null;
            cb(null, bi, pi);
            return;
          }
          const m = MENU_PAD[bi];
          if (m) this.menuQueue.push({ action: m, player: this.playerForPad(pi) });
        }
      });
      if (ax[0] !== axPrev[0] && ax[0] !== 0) this.menuQueue.push({ action: ax[0]! < 0 ? 'left' : 'right', player: this.playerForPad(pi) });
      if (ax[1] !== axPrev[1] && ax[1] !== 0) this.menuQueue.push({ action: ax[1]! < 0 ? 'up' : 'down', player: this.playerForPad(pi) });
      this.padPrev[pi] = now;
      this.padAxisPrev[pi] = ax;
    });
  }

  private playerForPad(pi: number): number {
    const p = this.padForPlayer.indexOf(pi);
    return p < 0 ? 0 : p;
  }

  /** Drain queued menu actions (each consumed once). */
  menu(): Array<{ action: MenuAction; player: number }> {
    const q = this.menuQueue;
    this.menuQueue = [];
    return q;
  }

  /** Raw key presses since last call (for debug hotkeys). */
  pressedKeys(): string[] {
    const q = this.keyQueue;
    this.keyQueue = [];
    return q;
  }

  endFrame(): void {
    this.pointer.moved = false;
    this.pointer.clicked = false;
    this.pointer.rightClicked = false;
    this.pointer.wheel = 0;
  }

  isKeyDown(code: string): boolean {
    return this.keys.has(code);
  }

  /** Current 16-bit gameplay input word for player 0-3 (3 and 4 use pads with P1's pad bindings). */
  sample(player: number): number {
    const s = this.settings.settings.input;
    const kb = player < 2 ? s.keyboard[player as 0 | 1] : null;
    const pb = s.gamepad[player === 1 ? 1 : 0];
    let v = 0;
    if (kb) {
      for (const action of GAME_ACTIONS) {
        if (kb[action].some((k) => this.keys.has(k))) v |= ACTION_BITS[action as GameAction];
      }
    }
    const pi = this.padForPlayer[player] ?? -1;
    const pad = pi >= 0 ? this.pads()[pi] : null;
    if (pad) {
      for (const action of GAME_ACTIONS) {
        if (pb[action].some((b) => pad.buttons[b]?.pressed)) v |= ACTION_BITS[action];
      }
      const dz = s.deadzone / 100;
      const x = pad.axes[0] ?? 0;
      const y = pad.axes[1] ?? 0;
      if (x < -dz) v |= ACTION_BITS.left;
      if (x > dz) v |= ACTION_BITS.right;
      if (y < -dz) v |= ACTION_BITS.up;
      if (y > dz) v |= ACTION_BITS.down;
    }
    return v;
  }

  connectedPads(): string[] {
    return this.pads().filter((p): p is Gamepad => !!p).map((p) => p.id);
  }
}
