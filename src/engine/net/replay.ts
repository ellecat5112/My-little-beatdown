/**
 * Deterministic replay logs: match metadata + the confirmed per-frame input
 * stream (run-length encoded). Re-simulating the inputs reproduces the match
 * bit-for-bit; the stored final checksum verifies that.
 */
import type { MatchConfig } from '../sim/types';

export interface ReplayMeta {
  mode: string;
  characters: string[];
  palettes: string[];
  stage: string;
  config: MatchConfig;
  /** Addons with simulation hooks that were active (must match to replay). */
  simAddons: string;
  /** Deterministic start-of-match modifiers (story/arcade), if any. */
  modifiers?: { startingMeter?: number[]; awakened?: number[] };
}

export interface ReplayFile {
  schema: 'mlb.replay/1';
  engineVersion: string;
  createdAt: string;
  meta: ReplayMeta;
  frames: number;
  /** Per controller: RLE "value:count" pairs in base36, comma separated. */
  inputs: string[];
  finalChecksum: string;
}

export function encodeRle(values: number[]): string {
  const out: string[] = [];
  let i = 0;
  while (i < values.length) {
    const v = values[i]!;
    let n = 1;
    while (i + n < values.length && values[i + n] === v) n++;
    out.push(n === 1 ? v.toString(36) : `${v.toString(36)}:${n.toString(36)}`);
    i += n;
  }
  return out.join(',');
}

export function decodeRle(s: string): number[] {
  if (!s) return [];
  const out: number[] = [];
  for (const part of s.split(',')) {
    const [v, n] = part.split(':');
    const value = parseInt(v!, 36);
    const count = n ? parseInt(n, 36) : 1;
    for (let k = 0; k < count; k++) out.push(value);
  }
  return out;
}

export class ReplayRecorder {
  private readonly streams: number[][];

  constructor(private readonly meta: ReplayMeta, private readonly engineVersion: string) {
    const width = meta.config.controls?.length ? Math.max(...meta.config.controls) + 1 : meta.characters.length;
    this.streams = Array.from({ length: width }, () => []);
  }

  /** Record the inputs used for the next frame (frame numbers start at 1). */
  record(inputs: readonly number[]): void {
    for (let i = 0; i < this.streams.length; i++) this.streams[i]!.push(inputs[i] ?? 0);
  }

  get length(): number {
    return this.streams[0]?.length ?? 0;
  }

  finish(finalChecksum: string): ReplayFile {
    return {
      schema: 'mlb.replay/1',
      engineVersion: this.engineVersion,
      createdAt: new Date().toISOString(),
      meta: this.meta,
      frames: this.length,
      inputs: this.streams.map(encodeRle),
      finalChecksum,
    };
  }
}

export class ReplayPlayer {
  private readonly streams: number[][];
  private cursor = 0;

  constructor(readonly file: ReplayFile) {
    this.streams = file.inputs.map(decodeRle);
  }

  get done(): boolean {
    return this.cursor >= this.file.frames;
  }

  get frame(): number {
    return this.cursor;
  }

  next(): number[] {
    const out = this.streams.map((s) => s[this.cursor] ?? 0);
    this.cursor++;
    return out;
  }
}
