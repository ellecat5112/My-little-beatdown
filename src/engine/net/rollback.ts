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
 *    frame instead of exceeding the rollback window.
 *  - Time sync: both peers report how far ahead they think they are; the
 *    side that runs ahead waits a few spread-out frames so rollbacks stay
 *    symmetric and short (GGPO-style frame advantage balancing).
 *  - Checksums of confirmed frames are exchanged to detect desyncs.
 *  - 3-4 player rings form a full mesh: every peer sends its own inputs to
 *    every other peer (per-peer acks, pings, time sync and checksums); the
 *    session waits for the slowest peer.
 */
import { snapshot, step, worldChecksum } from '../sim/simulate';
import type { MatchContext, SimEvent, WorldState } from '../sim/types';
import type { NetMessage, Transport } from './transport';

export const MAX_ROLLBACK = 10;
const INPUT_RING = 512;
const MAX_UNACKED = 90;
const CHECKSUM_INTERVAL = 30;
const PING_INTERVAL_MS = 300;
const SYNC_WINDOW = 40;
const SYNC_EVERY = 60;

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
  /** Average rollback depth (frames) over recent rollbacks. */
  avgRollback: number;
  /** Frames waited by time sync (running ahead of the remote). */
  syncWaits: number;
  /** Smoothed frame advantage over the remote (positive = we run ahead). */
  frameAdvantage: number;
  /** Milliseconds since the last packet from the remote. */
  silentMs: number;
}

/** What we know about one remote player's connection. */
interface PeerState {
  /** Newest frame of OUR inputs this peer has acknowledged. */
  ack: number;
  frame: number;
  ahead: number;
  aheadSamples: number[];
  lastRecvAt: number;
  pingMs: number;
  theirs: Map<number, number>;
}

interface PlayerInputs {
  values: number[];
  /** Frame number stored at each ring slot (-1 = empty). */
  frameOf: number[];
  lastKnownFrame: number;
  /** Left the match: neutral input from this frame on (-1 = still playing). */
  droppedFrom: number;
}

export class RollbackSession {
  world: WorldState;
  private readonly ring: Array<{ frame: number; world: WorldState } | null> = new Array(MAX_ROLLBACK + 2).fill(null);
  private readonly players: PlayerInputs[];
  /** Inputs actually used when each frame was simulated (to detect mispredictions). */
  private readonly used: number[][];
  private pendingRollback = -1;
  private readonly mine = new Map<number, number>();
  private readonly peers = new Map<number, PeerState>();
  private readonly defaultPeer: number;
  private pingId = 0;
  private lastPingAt = -Infinity;
  private syncWait = 0;
  private rollbackSamples: number[] = [];
  private emittedConfirmed: number;
  private lastChecked: number;
  /** Receives each frame's inputs once they are confirmed for every player (replay logging). */
  onConfirmed: ((frame: number, inputs: number[]) => void) | null = null;
  readonly stats: RollbackStats = {
    frame: 0, confirmedFrame: 0, lastRollbackFrames: 0, maxRollbackFrames: 0, totalRollbacks: 0, stalls: 0,
    pingMs: 0, desyncFrame: -1, checksumsCompared: 0, localChecksum: '--------',
    avgRollback: 0, syncWaits: 0, frameAdvantage: 0, silentMs: 0,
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
    /** Resuming mid-match: our own inputs the other peers already hold beyond `initial`. */
    own: { start: number; inputs: readonly number[] } | null = null,
  ) {
    this.world = snapshot(initial);
    const base = this.world.frame;
    this.emittedConfirmed = base;
    this.lastChecked = base;
    // One input stream per controller (tag teams share theirs).
    const count = Math.max(...ctx.config.controls) + 1;
    this.players = Array.from({ length: count }, () => {
      const p: PlayerInputs = { values: new Array(INPUT_RING).fill(0), frameOf: new Array(INPUT_RING).fill(-1), lastKnownFrame: base, droppedFrom: -1 };
      p.frameOf[base % INPUT_RING] = base;
      return p;
    });
    this.used = this.players.map(() => new Array(INPUT_RING).fill(0));
    const now = clock();
    for (let i = 0; i < count; i++) {
      if (i !== localPlayer) this.peers.set(i, { ack: 0, frame: 0, ahead: 0, aheadSamples: [], lastRecvAt: now, pingMs: 0, theirs: new Map() });
    }
    this.defaultPeer = [...this.peers.keys()][0] ?? -1;
    const lp = this.players[localPlayer]!;
    // Inputs we sent before losing the connection are binding: the others
    // may already have simulated with them.
    if (own) own.inputs.forEach((v, k) => own.start + k > base && this.setKnown(lp, own.start + k, v | 0));
    // The first `inputDelay` frames of the local player are neutral.
    for (let f = lp.lastKnownFrame + 1; f <= base + inputDelay; f++) this.setKnown(lp, f, 0);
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
    if (p.droppedFrom >= 0 && frame >= p.droppedFrom) return 0;
    if (p.frameOf[frame % INPUT_RING] === frame) return p.values[frame % INPUT_RING]!;
    // Prediction: repeat the last confirmed input.
    return p.values[p.lastKnownFrame % INPUT_RING]!;
  }

  /** Confirmed input of a player at a frame (caller checks it is confirmed). */
  private valueAt(p: PlayerInputs, frame: number): number {
    return p.droppedFrom >= 0 && frame >= p.droppedFrom ? 0 : p.values[frame % INPUT_RING]!;
  }

  get confirmedFrame(): number {
    let c = Infinity;
    for (const p of this.players) if (p.droppedFrom < 0) c = Math.min(c, p.lastKnownFrame);
    return c === Infinity ? this.world.frame : c;
  }

  /**
   * A player left for good: apply its last inputs (as the server collected
   * them from everyone), then it sends neutral input forever. Every peer
   * gets the same data, so they all agree on the exact frame.
   */
  dropPlayer(player: number, start: number, inputs: readonly number[]): void {
    const p = this.players[player];
    if (!p || player === this.localPlayer || p.droppedFrom >= 0) return;
    const peer = this.peers.get(player);
    if (peer) this.handle({ t: 'input', player, start, inputs: [...inputs], ack: 0, frame: -1, ahead: 0 }, peer);
    p.droppedFrom = Math.max(p.lastKnownFrame + 1, start + inputs.length);
    for (let f = p.droppedFrom; f <= this.world.frame; f++) {
      if (this.used[player]![f % INPUT_RING] !== 0) {
        if (this.pendingRollback < 0 || f < this.pendingRollback) this.pendingRollback = f;
        break;
      }
    }
    this.peers.delete(player);
  }

  /** A peer reconnected with a fresh session: re-send everything it may lack. */
  resetPeer(player: number): void {
    const p = this.peers.get(player);
    if (!p) return;
    p.ack = 0;
    p.aheadSamples = [];
    p.lastRecvAt = this.clock();
  }

  isDropped(player: number): boolean {
    return (this.players[player]?.droppedFrom ?? -1) >= 0;
  }

  /** Submit this frame's local input. Returns false if the session stalled. */
  get playerCount(): number {
    return this.players.length;
  }

  /** Milliseconds since each remote player was last heard from. */
  peerSilence(): Map<number, number> {
    const now = this.clock();
    const out = new Map<number, number>();
    for (const [i, p] of this.peers) out.set(i, Math.round(now - p.lastRecvAt));
    return out;
  }

  private updateSilence(): void {
    let worst = 0;
    for (const v of this.peerSilence().values()) worst = Math.max(worst, v);
    this.stats.silentMs = worst;
  }

  advance(localInput: number): boolean {
    this.poll();
    this.updateSilence();
    const nextFrame = this.world.frame + 1;
    if (nextFrame - this.confirmedFrame > MAX_ROLLBACK) {
      // Wait for the remote rather than exceed the rollback window.
      this.stats.stalls++;
      this.sendInputs();
      return false;
    }
    if (this.syncWait > 0 && this.world.frame % 4 === 0) {
      // Time sync: we run ahead of the remote; let it catch up one frame.
      this.syncWait--;
      this.stats.syncWaits++;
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
    this.updateTimeSync();
    this.stats.frame = this.world.frame;
    this.stats.confirmedFrame = this.confirmedFrame;
    return true;
  }

  /**
   * Keep the connection serviced without simulating (before the start
   * signal, or after the match ended so the remote can confirm its last
   * frames even if packets were lost).
   */
  pump(): void {
    this.poll();
    this.updateSilence();
    this.sendInputs();
    // Late inputs can still correct frames we already simulated.
    if (this.pendingRollback >= 0) this.rollbackTo(this.pendingRollback);
    this.recordConfirmedChecksum();
    this.emitConfirmed();
    this.stats.confirmedFrame = this.confirmedFrame;
  }

  /** Our frame advantage estimate: how far ahead of a remote peer we run. */
  private localAhead(p: PeerState): number {
    const pingFrames = p.pingMs / 2 / (1000 / 60);
    return this.world.frame - (p.frame + pingFrames);
  }

  private updateTimeSync(): void {
    if (this.world.frame % SYNC_EVERY !== 0) return;
    // Wait for the peer we are furthest ahead of (the slowest one).
    let worst = -Infinity;
    for (const p of this.peers.values()) {
      if (p.aheadSamples.length < 10) continue;
      worst = Math.max(worst, p.aheadSamples.reduce((a, b) => a + b, 0) / p.aheadSamples.length);
    }
    if (worst === -Infinity) return;
    this.stats.frameAdvantage = Math.round(worst * 10) / 10;
    // Only the side that is clearly ahead waits; spread over several frames.
    if (worst >= 1.5) this.syncWait = Math.min(8, Math.round(worst));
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
    this.rollbackSamples.push(n);
    if (this.rollbackSamples.length > 60) this.rollbackSamples.shift();
    this.stats.avgRollback = Math.round((this.rollbackSamples.reduce((a, b) => a + b, 0) / this.rollbackSamples.length) * 10) / 10;
    this.stats.lastRollbackFrames = n;
    this.stats.maxRollbackFrames = Math.max(this.stats.maxRollbackFrames, n);
    this.stats.totalRollbacks++;
    while (this.world.frame < current) this.simulateFrame(true);
  }

  private emitConfirmed(): void {
    const c = this.confirmedFrame;
    while (this.emittedConfirmed < c) {
      const f = ++this.emittedConfirmed;
      this.onConfirmed?.(f, this.players.map((p) => this.valueAt(p, f)));
    }
  }

  /**
   * The state at the end of a confirmed frame is final: checksum it. The
   * confirmed frame can jump several frames at once (batched packets), so
   * every exchange point (multiple of CHECKSUM_INTERVAL) crossed is covered.
   */
  private recordConfirmedChecksum(): void {
    if (this.pendingRollback >= 0) return;
    const c = Math.min(this.confirmedFrame, this.world.frame);
    for (let k = Math.max(this.lastChecked + 1, c - MAX_ROLLBACK); k <= c; k++) {
      const exchange = k % CHECKSUM_INTERVAL === 0;
      if (!exchange && k !== c) continue;
      const sum = this.stateChecksum(k);
      if (sum === null) continue;
      this.mine.set(k, sum);
      this.stats.localChecksum = sum.toString(16).padStart(8, '0');
      if (exchange) this.transport.send({ t: 'checksum', frame: k, sum });
      this.compare(k);
    }
    if (c > this.lastChecked) this.lastChecked = c;
    for (const k of this.mine.keys()) if (k < c - 600) this.mine.delete(k);
  }

  /** Checksum of the world as it was at the end of `frame` (if still known). */
  private stateChecksum(frame: number): number | null {
    if (frame === this.world.frame) return worldChecksum(this.world);
    const slot = this.ring[(frame + 1) % this.ring.length];
    return slot && slot.frame === frame + 1 ? worldChecksum(slot.world) : null;
  }

  private compare(frame: number): void {
    const a = this.mine.get(frame);
    if (a === undefined) return;
    for (const p of this.peers.values()) {
      const b = p.theirs.get(frame);
      if (b === undefined) continue;
      this.stats.checksumsCompared++;
      if (a !== b && this.stats.desyncFrame < 0) this.stats.desyncFrame = frame;
      p.theirs.delete(frame);
    }
  }

  private sendInputs(): void {
    const lp = this.players[this.localPlayer]!;
    const end = lp.lastKnownFrame;
    const acks = this.players.map((p) => p.lastKnownFrame);
    // Each peer gets the inputs it has not acknowledged yet, and our frame
    // advantage over that particular peer.
    for (const [i, p] of this.peers) {
      const start = Math.max(1, p.ack + 1, end - MAX_UNACKED);
      if (end < start) continue;
      const inputs: number[] = [];
      for (let f = start; f <= end; f++) inputs.push(lp.values[f % INPUT_RING]!);
      const msg: NetMessage = { t: 'input', player: this.localPlayer, start, inputs, ack: this.remoteKnown(), acks, frame: this.world.frame, ahead: Math.round(this.localAhead(p) * 10) / 10 };
      if (this.transport.sendTo) this.transport.sendTo(i, msg);
      else this.transport.send(msg);
    }
    const now = this.clock();
    if (now - this.lastPingAt >= PING_INTERVAL_MS) {
      this.lastPingAt = now;
      this.transport.send({ t: 'ping', id: ++this.pingId, sent: now });
    }
  }

  /** Newest frame for which we know every remote player's input. */
  private remoteKnown(): number {
    let m = Infinity;
    this.players.forEach((p, i) => {
      if (i !== this.localPlayer && p.droppedFrom < 0) m = Math.min(m, p.lastKnownFrame);
    });
    return m === Infinity ? 0 : m;
  }

  private poll(): void {
    const msgs = this.transport.receive();
    const now = this.clock();
    for (const msg of msgs) {
      const peer = this.peers.get(msg.from ?? (msg.t === 'input' ? msg.player : this.defaultPeer));
      if (!peer) continue;
      peer.lastRecvAt = now;
      this.handle(msg, peer);
    }
  }

  /**
   * Inputs that arrived some other way (a reconnecting peer catching up
   * from the server's log, or a spectator feed). Same rules as packets.
   */
  injectInputs(player: number, start: number, inputs: readonly number[]): void {
    const peer = this.peers.get(player);
    if (!peer) return;
    this.handle({ t: 'input', player, start, inputs: [...inputs], ack: 0, frame: -1, ahead: 0 }, peer);
  }

  private handle(msg: NetMessage, peer: PeerState): void {
    switch (msg.t) {
      case 'input': {
        if (msg.player === this.localPlayer) return;
        peer.ack = Math.max(peer.ack, msg.acks?.[this.localPlayer] ?? msg.ack);
        if (typeof msg.frame === 'number' && msg.frame >= peer.frame) {
          peer.frame = msg.frame;
          peer.ahead = typeof msg.ahead === 'number' ? msg.ahead : 0;
          // Symmetric estimate: half the difference between both views.
          peer.aheadSamples.push((this.localAhead(peer) - peer.ahead) / 2);
          if (peer.aheadSamples.length > SYNC_WINDOW) peer.aheadSamples.shift();
        }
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
        peer.theirs.set(msg.frame, msg.sum);
        if (peer.theirs.size > 64) peer.theirs.delete(peer.theirs.keys().next().value!);
        this.compare(msg.frame);
        break;
      case 'ping': {
        const pong: NetMessage = { t: 'pong', id: msg.id, sent: msg.sent };
        if (this.transport.sendTo && msg.from !== undefined) this.transport.sendTo(msg.from, pong);
        else this.transport.send(pong);
        break;
      }
      case 'pong':
        peer.pingMs = Math.round(this.clock() - msg.sent);
        this.stats.pingMs = Math.max(...[...this.peers.values()].map((p) => p.pingMs));
        break;
    }
  }

  /** Inputs for a recent frame if confirmed for every player, else null. */
  confirmedInputs(frame: number): number[] | null {
    if (frame > this.confirmedFrame || frame <= this.confirmedFrame - INPUT_RING + 1) return null;
    return this.players.map((p) => this.valueAt(p, frame));
  }

  /** Inputs we hold for a player from `start` on (answering the server's 'collect'). */
  knownInputs(player: number, start: number): number[] {
    const p = this.players[player];
    const out: number[] = [];
    if (!p) return out;
    for (let f = Math.max(start, p.lastKnownFrame - INPUT_RING + 2); f <= p.lastKnownFrame; f++) {
      if (p.frameOf[f % INPUT_RING] !== f) break;
      out.push(p.values[f % INPUT_RING]!);
    }
    // Only a contiguous run from `start` is useful.
    return start >= p.lastKnownFrame - INPUT_RING + 2 ? out : [];
  }
}
