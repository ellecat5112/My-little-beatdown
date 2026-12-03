/**
 * Rollback netcode session (GGPO-style) on top of the deterministic sim.
 *
 *  - Local inputs are scheduled `inputDelay` frames in the future and every
 *    packet re-sends all not-yet-acknowledged inputs, so loss heals itself.
 *  - Missing remote inputs are PREDICTED by repeating the last known input.
 *  - A ring buffer keeps world snapshots for the last MAX_ROLLBACK frames.
 *  - When a late remote input contradicts the prediction, the session restores
 *    the snapshot at that frame and re-simulates forward to the present.
 *  - If the local side runs too far ahead of confirmed inputs it stalls a
 *    frame (time sync) instead of exceeding the rollback window.
 *  - Checksums of confirmed frames are exchanged to detect desyncs.
 */
import { snapshot, step, worldChecksum } from '../sim/simulate';
import type { MatchContext, SimEvent, WorldState } from '../sim/types';
import type { NetMessage, Transport } from './transport';

export const MAX_ROLLBACK = 10;
const INPUT_RING = 512;
const MAX_UNACKED = 90;
const CHECKSUM_INTERVAL = 30;

export interface RollbackStats {
  frame: number;
  confirmedFrame: number;
  lastRollbackFrames: number;
  maxRollbackFrames: number;
  totalRollbacks: number;
  stalls: number;
  pingMs: number;
  desyncFrame: number;
  checksumsCompared: number;
  localChecksum: string;
}

interface PlayerInputs {
  values: number[];
  /** Frame number stored at each ring slot (-1 = empty). */
  frameOf: number[];
  lastKnownFrame: number;
}

export class RollbackSession {
  world: WorldState;
  private readonly ring: Array<{ frame: number; world: WorldState } | null> = new Array(MAX_ROLLBACK + 2).fill(null);
  private readonly players: PlayerInputs[];
  /** Inputs actually used when each frame was simulated (to detect mispredictions). */
  private readonly used: number[][];
  private pendingRollback = -1;
  private remoteAck = 0;
  private readonly mine = new Map<number, number>();
  private readonly theirs = new Map<number, number>();
  private pingId = 0;
  private emittedConfirmed: number;
  /** Receives each frame's inputs once they are confirmed for every player (replay logging). */
  onConfirmed: ((frame: number, inputs: number[]) => void) | null = null;
  readonly stats: RollbackStats = {
    frame: 0, confirmedFrame: 0, lastRollbackFrames: 0, maxRollbackFrames: 0, totalRollbacks: 0, stalls: 0,
    pingMs: 0, desyncFrame: -1, checksumsCompared: 0, localChecksum: '--------',
  };

  constructor(
    private readonly ctx: MatchContext,
    initial: WorldState,
    readonly localPlayer: number,
    private readonly transport: Transport,
    readonly inputDelay: number,
    /** Called for every simulated frame (including re-simulations) with its events. */
    private readonly onEvents: (frame: number, events: SimEvent[], resim: boolean) => void = () => {},
    private readonly clock: () => number = () => performance.now(),
  ) {
    this.world = snapshot(initial);
    const base = this.world.frame;
    this.emittedConfirmed = base;
    this.players = ctx.chars.map(() => {
      const p: PlayerInputs = { values: new Array(INPUT_RING).fill(0), frameOf: new Array(INPUT_RING).fill(-1), lastKnownFrame: base };
      p.frameOf[base % INPUT_RING] = base;
      return p;
    });
    this.used = ctx.chars.map(() => new Array(INPUT_RING).fill(0));
    // The first `inputDelay` frames of the local player are neutral.
    const lp = this.players[localPlayer]!;
    for (let f = base + 1; f <= base + inputDelay; f++) this.setKnown(lp, f, 0);
  }

  private setKnown(p: PlayerInputs, frame: number, value: number): void {
    const i = frame % INPUT_RING;
    p.values[i] = value;
    p.frameOf[i] = frame;
    for (;;) {
      const nf = p.lastKnownFrame + 1;
      if (p.frameOf[nf % INPUT_RING] === nf) p.lastKnownFrame = nf;
      else break;
    }
  }

  private inputFor(player: number, frame: number): number {
    const p = this.players[player]!;
    if (p.frameOf[frame % INPUT_RING] === frame) return p.values[frame % INPUT_RING]!;
    // Prediction: repeat the last confirmed input.
    return p.values[p.lastKnownFrame % INPUT_RING]!;
  }

  get confirmedFrame(): number {
    let c = Infinity;
    for (const p of this.players) c = Math.min(c, p.lastKnownFrame);
    return c;
  }

  /** Submit this frame's local input. Returns false if the session stalled. */
  advance(localInput: number): boolean {
    this.poll();
    const nextFrame = this.world.frame + 1;
    if (nextFrame - this.confirmedFrame > MAX_ROLLBACK) {
      // Time sync: wait for the remote rather than exceed the rollback window.
      this.stats.stalls++;
      this.sendInputs();
      return false;
    }
    const lp = this.players[this.localPlayer]!;
    const target = nextFrame + this.inputDelay;
    if (lp.frameOf[target % INPUT_RING] !== target) this.setKnown(lp, target, localInput);
    this.sendInputs();
    if (this.pendingRollback >= 0) this.rollbackTo(this.pendingRollback);
    this.simulateFrame(false);
    this.recordConfirmedChecksum();
    this.emitConfirmed();
    this.stats.frame = this.world.frame;
    this.stats.confirmedFrame = this.confirmedFrame;
    return true;
  }

  private simulateFrame(resim: boolean): void {
    const f = this.world.frame + 1;
    this.ring[f % this.ring.length] = { frame: f, world: snapshot(this.world) };
    const inputs = this.players.map((_, i) => this.inputFor(i, f));
    for (let i = 0; i < inputs.length; i++) this.used[i]![f % INPUT_RING] = inputs[i]!;
    step(this.ctx, this.world, inputs);
    this.onEvents(this.world.frame, this.world.events, resim);
  }

  private rollbackTo(frame: number): void {
    this.pendingRollback = -1;
    const current = this.world.frame;
    if (frame > current) return;
    const slot = this.ring[frame % this.ring.length];
    if (!slot || slot.frame !== frame) {
      this.stats.desyncFrame = frame; // outside the rollback window: cannot recover
      return;
    }
    this.world = snapshot(slot.world);
    const n = current - frame + 1;
    this.stats.lastRollbackFrames = n;
    this.stats.maxRollbackFrames = Math.max(this.stats.maxRollbackFrames, n);
    this.stats.totalRollbacks++;
    while (this.world.frame < current) this.simulateFrame(true);
  }

  private emitConfirmed(): void {
    const c = this.confirmedFrame;
    while (this.emittedConfirmed < c) {
      const f = ++this.emittedConfirmed;
      this.onConfirmed?.(f, this.players.map((p) => p.values[f % INPUT_RING]!));
    }
  }

  /** The state at the end of the newest confirmed frame is final: checksum it. */
  private recordConfirmedChecksum(): void {
    const c = Math.min(this.confirmedFrame, this.world.frame);
    if (this.mine.has(c)) return;
    let sum: number | null = null;
    if (c === this.world.frame && this.pendingRollback < 0) sum = worldChecksum(this.world);
    else {
      const slot = this.ring[(c + 1) % this.ring.length];
      if (slot && slot.frame === c + 1) sum = worldChecksum(slot.world);
    }
    if (sum === null) return;
    this.mine.set(c, sum);
    this.stats.localChecksum = sum.toString(16).padStart(8, '0');
    if (c % CHECKSUM_INTERVAL === 0) this.transport.send({ t: 'checksum', frame: c, sum });
    this.compare(c);
    for (const k of this.mine.keys()) if (k < c - 600) this.mine.delete(k);
  }

  private compare(frame: number): void {
    const a = this.mine.get(frame);
    const b = this.theirs.get(frame);
    if (a === undefined || b === undefined) return;
    this.stats.checksumsCompared++;
    if (a !== b && this.stats.desyncFrame < 0) this.stats.desyncFrame = frame;
    this.theirs.delete(frame);
  }

  private sendInputs(): void {
    const lp = this.players[this.localPlayer]!;
    const end = lp.lastKnownFrame;
    const start = Math.max(1, this.remoteAck + 1, end - MAX_UNACKED);
    if (end >= start) {
      const inputs: number[] = [];
      for (let f = start; f <= end; f++) inputs.push(lp.values[f % INPUT_RING]!);
      this.transport.send({ t: 'input', player: this.localPlayer, start, inputs, ack: this.remoteKnown() });
    }
    if (this.world.frame % 20 === 0) this.transport.send({ t: 'ping', id: ++this.pingId, sent: this.clock() });
  }

  /** Newest frame for which we know every remote player's input. */
  private remoteKnown(): number {
    let m = Infinity;
    this.players.forEach((p, i) => {
      if (i !== this.localPlayer) m = Math.min(m, p.lastKnownFrame);
    });
    return m === Infinity ? 0 : m;
  }

  private poll(): void {
    for (const msg of this.transport.receive()) this.handle(msg);
  }

  private handle(msg: NetMessage): void {
    switch (msg.t) {
      case 'input': {
        if (msg.player === this.localPlayer) return;
        this.remoteAck = Math.max(this.remoteAck, msg.ack);
        const p = this.players[msg.player];
        if (!p) return;
        for (let k = 0; k < msg.inputs.length; k++) {
          const frame = msg.start + k;
          if (frame <= p.lastKnownFrame || p.frameOf[frame % INPUT_RING] === frame) continue;
          if (frame > this.world.frame + INPUT_RING / 2) break;
          const value = msg.inputs[k]!;
          this.setKnown(p, frame, value);
          if (frame <= this.world.frame && this.used[msg.player]![frame % INPUT_RING] !== value) {
            if (this.pendingRollback < 0 || frame < this.pendingRollback) this.pendingRollback = frame;
          }
        }
        break;
      }
      case 'checksum':
        this.theirs.set(msg.frame, msg.sum);
        this.compare(msg.frame);
        break;
      case 'ping':
        this.transport.send({ t: 'pong', id: msg.id, sent: msg.sent });
        break;
      case 'pong':
        this.stats.pingMs = Math.round(this.clock() - msg.sent);
        break;
    }
  }

  /** Inputs for a recent frame if confirmed for every player, else null. */
  confirmedInputs(frame: number): number[] | null {
    if (frame > this.confirmedFrame || frame <= this.confirmedFrame - INPUT_RING + 1) return null;
    return this.players.map((p) => p.values[frame % INPUT_RING]!);
  }
}
