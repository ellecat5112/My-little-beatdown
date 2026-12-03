/**
 * Turns one player's gameplay input word into menu actions with key-repeat,
 * so two local players can drive separate cursors (character select) using
 * their own bindings: L = confirm, M = back, S = aux, H = aux2,
 * I = tabL, A = tabR, START = start.
 */
import { IN_AWAKEN, IN_DOWN, IN_HEAVY, IN_INTERACT, IN_LEFT, IN_LIGHT, IN_MEDIUM, IN_RIGHT, IN_SPECIAL, IN_START, IN_UP } from '../../engine/core/input';
import type { MenuAction } from '../../engine/input/inputManager';

const MAP: Array<[number, MenuAction, boolean]> = [
  [IN_UP, 'up', true],
  [IN_DOWN, 'down', true],
  [IN_LEFT, 'left', true],
  [IN_RIGHT, 'right', true],
  [IN_LIGHT, 'confirm', false],
  [IN_START, 'confirm', false],
  [IN_MEDIUM, 'back', false],
  [IN_SPECIAL, 'aux', false],
  [IN_HEAVY, 'aux2', false],
  [IN_INTERACT, 'tabL', false],
  [IN_AWAKEN, 'tabR', false],
];

export class PlayerMenuReader {
  private prev = 0;
  private held = new Map<number, number>();

  read(input: number): MenuAction[] {
    const out: MenuAction[] = [];
    for (const [bit, action, repeat] of MAP) {
      const down = (input & bit) !== 0;
      const was = (this.prev & bit) !== 0;
      if (down && !was) {
        out.push(action);
        this.held.set(bit, 0);
      } else if (down && repeat) {
        const t = (this.held.get(bit) ?? 0) + 1;
        this.held.set(bit, t);
        if (t > 18 && (t - 18) % 5 === 0) out.push(action);
      }
    }
    this.prev = input;
    return out;
  }

  /** Swallow currently held buttons (e.g. right after a scene opens). */
  prime(input: number): void {
    this.prev = input;
  }
}
