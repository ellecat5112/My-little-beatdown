/**
 * Real network transports for online matches.
 *
 *   RtcLink         WebRTC DataChannel between the two fighters (P2P).
 *                   Unordered + no retransmits: the rollback protocol
 *                   re-sends unacknowledged inputs itself, so a lost packet
 *                   never blocks newer ones (no head-of-line blocking).
 *   RelayTransport  Game packets tunnelled through the lobby server's
 *                   WebSocket when P2P cannot connect (strict NAT, no TURN).
 *   HybridTransport Receives from both, sends over P2P when it is open and
 *                   over the relay otherwise, so the two peers never disagree
 *                   about which path is "the" link.
 *
 * Signaling (offer/answer/ICE) travels through the lobby server.
 */
import type { LinkKind } from '../../../shared/net-protocol';
import type { NetMessage, Transport } from './transport';

export interface RtcSignal {
  sdp?: { type: 'offer' | 'answer'; sdp: string };
  candidate?: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } | null;
}

/** Minimal shape check for packets arriving from the network. */
export function isNetMessage(v: unknown): v is NetMessage {
  if (!v || typeof v !== 'object') return false;
  const m = v as { t?: unknown };
  switch (m.t) {
    case 'input': {
      const x = v as { player?: unknown; start?: unknown; inputs?: unknown; ack?: unknown; acks?: unknown };
      const acksOk = x.acks === undefined || (Array.isArray(x.acks) && x.acks.length <= 8 && x.acks.every((i) => Number.isInteger(i)));
      return Number.isInteger(x.player) && Number.isInteger(x.start) && Number.isInteger(x.ack) && acksOk && Array.isArray(x.inputs) && x.inputs.length <= 256 && x.inputs.every((i) => Number.isInteger(i));
    }
    case 'checksum':
      return Number.isInteger((v as { frame?: unknown }).frame) && typeof (v as { sum?: unknown }).sum === 'number';
    case 'ping':
    case 'pong':
      return typeof (v as { sent?: unknown }).sent === 'number';
    default:
      return false;
  }
}

/**
 * Parses ICE server entries from settings:
 *   "stun:stun.example.org:3478"
 *   "turn:turn.example.org:3478|username|credential"
 */
export function parseIceServers(list: string[]): RTCIceServer[] {
  const out: RTCIceServer[] = [];
  for (const raw of list) {
    const [urls, username, credential] = raw.split('|').map((s) => s.trim());
    if (!urls || !/^(stun|stuns|turn|turns):/.test(urls)) continue;
    out.push(username ? { urls, username, credential: credential ?? '' } : { urls });
  }
  return out;
}

export function rtcAvailable(): boolean {
  return typeof RTCPeerConnection !== 'undefined';
}

export interface RtcLinkLike extends Transport {
  readonly open: boolean;
  readonly failed: boolean;
  start(): Promise<void>;
  handleSignal(s: RtcSignal): Promise<void>;
}

export class RtcLink implements RtcLinkLike {
  private readonly pc: RTCPeerConnection;
  private readonly dc: RTCDataChannel;
  private inbox: NetMessage[] = [];
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private closed = false;
  failed = false;

  constructor(
    private readonly offerer: boolean,
    iceServers: RTCIceServer[],
    private readonly sendSignal: (s: RtcSignal) => void,
  ) {
    this.pc = new RTCPeerConnection({ iceServers });
    // Negotiated channel: both sides create it with the same id, so there is
    // no extra round trip waiting for `ondatachannel`.
    this.dc = this.pc.createDataChannel('mlb-game', { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
    this.dc.onmessage = (e) => {
      if (typeof e.data !== 'string' || e.data.length > 16384) return;
      try {
        const msg = JSON.parse(e.data) as unknown;
        if (isNetMessage(msg)) this.inbox.push(msg);
      } catch {
        /* ignore garbage */
      }
    };
    this.pc.onicecandidate = (e) => {
      if (e.candidate) this.sendSignal({ candidate: e.candidate.toJSON() as RtcSignal['candidate'] });
    };
    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === 'failed') this.failed = true;
    };
  }

  get open(): boolean {
    return !this.closed && this.dc.readyState === 'open';
  }

  async start(): Promise<void> {
    if (!this.offerer) return;
    try {
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      this.sendSignal({ sdp: { type: 'offer', sdp: this.pc.localDescription!.sdp } });
    } catch {
      this.failed = true;
    }
  }

  async handleSignal(s: RtcSignal): Promise<void> {
    if (this.closed) return;
    try {
      if (s.sdp && (s.sdp.type === 'offer' || s.sdp.type === 'answer') && typeof s.sdp.sdp === 'string') {
        await this.pc.setRemoteDescription({ type: s.sdp.type, sdp: s.sdp.sdp });
        for (const c of this.pendingCandidates.splice(0)) await this.pc.addIceCandidate(c);
        if (s.sdp.type === 'offer') {
          const answer = await this.pc.createAnswer();
          await this.pc.setLocalDescription(answer);
          this.sendSignal({ sdp: { type: 'answer', sdp: this.pc.localDescription!.sdp } });
        }
      } else if (s.candidate && typeof s.candidate.candidate === 'string') {
        const c: RTCIceCandidateInit = { candidate: s.candidate.candidate, sdpMid: s.candidate.sdpMid ?? null, sdpMLineIndex: s.candidate.sdpMLineIndex ?? null };
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(c);
        else this.pendingCandidates.push(c);
      }
    } catch {
      this.failed = true;
    }
  }

  send(msg: NetMessage): void {
    if (!this.open) return;
    try {
      this.dc.send(JSON.stringify(msg));
    } catch {
      /* buffer full / closing: the protocol re-sends */
    }
  }

  receive(): NetMessage[] {
    const out = this.inbox;
    this.inbox = [];
    return out;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.dc.close();
      this.pc.close();
    } catch {
      /* ignore */
    }
  }
}

export class RelayTransport implements Transport {
  private inbox: NetMessage[] = [];
  private closed = false;

  constructor(private readonly sendFn: (data: NetMessage) => void) {}

  /** Called by the online service for every `relay` message from the server. */
  push(data: unknown): void {
    if (!this.closed && isNetMessage(data)) this.inbox.push(data);
  }

  send(msg: NetMessage): void {
    if (!this.closed) this.sendFn(msg);
  }

  receive(): NetMessage[] {
    const out = this.inbox;
    this.inbox = [];
    return out;
  }

  close(): void {
    this.closed = true;
    this.inbox = [];
  }
}

export class HybridTransport implements Transport {
  constructor(
    public rtc: RtcLinkLike | null,
    readonly relay: RelayTransport,
    private readonly allowRelay: boolean,
  ) {}

  /** Swap in a freshly negotiated P2P link (after a reconnect); the relay stays. */
  replaceRtc(rtc: RtcLinkLike | null): void {
    this.rtc?.close();
    this.rtc = rtc;
  }

  get kind(): LinkKind {
    return this.rtc?.open ? 'rtc' : 'relay';
  }

  /** True when packets can flow at all. */
  get usable(): boolean {
    return !!this.rtc?.open || this.allowRelay;
  }

  send(msg: NetMessage): void {
    if (this.rtc?.open) this.rtc.send(msg);
    else if (this.allowRelay) this.relay.send(msg);
  }

  receive(): NetMessage[] {
    const a = this.rtc ? this.rtc.receive() : [];
    const b = this.relay.receive();
    return a.length ? (b.length ? a.concat(b) : a) : b;
  }

  close(): void {
    this.rtc?.close();
    this.relay.close();
  }
}
