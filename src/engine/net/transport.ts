/**
 * Transport abstraction for rollback peers. Real transports (WebRTC
 * DataChannels / WebSocket relay) implement the same tiny interface; the
 * LoopbackTransport + LatencySimulator let us test netcode entirely offline.
 */

export type NetMessage =
  /**
   * `frame`: sender's current frame; `ahead`: how many frames the sender
   * thinks it runs ahead of us (used for time sync).
   */
  | { t: 'input'; player: number; start: number; inputs: number[]; ack: number; frame: number; ahead: number }
  | { t: 'checksum'; frame: number; sum: number }
  | { t: 'ping'; id: number; sent: number }
  | { t: 'pong'; id: number; sent: number };

export interface Transport {
  send(msg: NetMessage): void;
  /** Drain received messages (polled once per frame by the session). */
  receive(): NetMessage[];
  close(): void;
}

export interface LatencyProfile {
  /** One-way base delay in milliseconds. */
  delayMs: number;
  /** +/- random jitter in milliseconds. */
  jitterMs: number;
  /** Packet loss percent (0-100). */
  lossPercent: number;
}

export const LATENCY_PRESETS: Array<{ name: string; profile: LatencyProfile }> = [
  { name: 'LAN (2ms)', profile: { delayMs: 2, jitterMs: 1, lossPercent: 0 } },
  { name: 'Good (30ms)', profile: { delayMs: 30, jitterMs: 5, lossPercent: 0 } },
  { name: 'Regional (60ms)', profile: { delayMs: 60, jitterMs: 15, lossPercent: 1 } },
  { name: 'Cross-country (100ms)', profile: { delayMs: 100, jitterMs: 25, lossPercent: 2 } },
  { name: 'Rough Wi-Fi (80ms, 10% loss)', profile: { delayMs: 80, jitterMs: 40, lossPercent: 10 } },
];

/**
 * In-process transport pair with simulated latency, jitter and packet loss.
 * Uses its own clock function so tests can drive it with virtual time.
 * (Network timing is outside the deterministic simulation by design.)
 */
export class SimulatedLink {
  private queues: [Array<{ at: number; msg: NetMessage }>, Array<{ at: number; msg: NetMessage }>] = [[], []];
  private rngState = 0x2545f491;
  constructor(public profile: LatencyProfile, private readonly now: () => number = () => performance.now()) {}

  private rand(): number {
    // xorshift32, deterministic per link (handy for reproducing test runs)
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return (x >>> 0) / 4294967296;
  }

  endpoint(side: 0 | 1): Transport {
    const outQ = this.queues[side === 0 ? 1 : 0];
    const inQ = this.queues[side];
    return {
      send: (msg) => {
        if (this.rand() * 100 < this.profile.lossPercent) return;
        const jitter = (this.rand() * 2 - 1) * this.profile.jitterMs;
        outQ.push({ at: this.now() + Math.max(0, this.profile.delayMs + jitter), msg: structuredClone(msg) });
      },
      receive: () => {
        const t = this.now();
        const ready: NetMessage[] = [];
        for (let i = inQ.length - 1; i >= 0; i--) {
          if (inQ[i]!.at <= t) {
            ready.push(inQ[i]!.msg);
            inQ.splice(i, 1);
          }
        }
        return ready.reverse();
      },
      close: () => {
        inQ.length = 0;
      },
    };
  }
}
