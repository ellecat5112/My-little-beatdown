/**
 * Input history (presentation only): collapses identical consecutive inputs
 * into one row with a frame count, fighting-game style:
 *   "6   M    3"  -> forward + Medium, held 3 frames
 */
import { describeInput, toNumpad } from '../core/input';

interface Row {
  dir: number;
  buttons: string;
  frames: number;
}

const ARROWS: Record<number, string> = { 1: '1', 2: '2', 3: '3', 4: '4', 5: 'N', 6: '6', 7: '7', 8: '8', 9: '9' };

export class InputHistory {
  private rows: Row[][] = [];
  private lastRaw: number[] = [];
  constructor(private readonly maxRows = 12) {}

  /** Record one simulated frame of raw input words for every player. */
  push(inputs: readonly number[], facings: readonly number[]): void {
    inputs.forEach((raw, i) => {
      const rows = (this.rows[i] ??= []);
      const dir = toNumpad(raw, facings[i] ?? 1);
      const buttons = describeInput(raw);
      const prevRaw = this.lastRaw[i] ?? -1;
      this.lastRaw[i] = raw;
      const top = rows[0];
      // New pressed buttons always open a new row; holding extends the row.
      const newPress = describeInput(raw & ~(prevRaw < 0 ? 0 : prevRaw));
      if (top && top.dir === dir && top.buttons === buttons && !newPress) {
        top.frames = Math.min(top.frames + 1, 999);
        return;
      }
      rows.unshift({ dir, buttons, frames: 1 });
      if (rows.length > this.maxRows) rows.length = this.maxRows;
    });
  }

  lines(player: number, count = this.maxRows): string[] {
    return (this.rows[player] ?? []).slice(0, count).map((r) => `${ARROWS[r.dir] ?? '?'} ${r.buttons.padEnd(3, ' ').slice(0, 3)} ${String(r.frames).padStart(3, ' ')}`);
  }

  clear(): void {
    this.rows = [];
    this.lastRaw = [];
  }
}
