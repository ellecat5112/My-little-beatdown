/**
 * OnlineService: client-side state for online play, independent of the UI.
 *
 *   - connection to a lobby server (SignalingClient)
 *   - room browser list, current room state, chat log
 *   - match setup: when the server starts a match, the two fighters try a
 *     WebRTC DataChannel (with the server relaying offer/answer/ICE) and fall
 *     back to relaying game packets through the server; then they report
 *     "peerReady" and wait for "matchGo"
 *   - spectators collect the confirmed input stream for a SpectatorDriver
 *   - results / link stats reporting, post-match "linger" pumping
 *
 * Scenes poll this object every tick (it never touches the canvas).
 */
import type {
  ClientCompat,
  LinkKind,
  LinkStats,
  MatchEndReason,
  MatchInfo,
  PublicMember,
  RoomSettingsInput,
  RoomState,
  RoomSummary,
  ServerMessage,
} from '../../../shared/net-protocol';
import { HybridTransport, RelayTransport, type RtcLinkLike, type RtcSignal } from './rtcLink';
import { SignalingClient, type ConnectionStatus, type SocketFactory } from './signalingClient';

export type RtcFactory = (offerer: boolean, sendSignal: (s: RtcSignal) => void) => RtcLinkLike;

export interface OnlineDeps {
  compat: ClientCompat;
  socketFactory?: SocketFactory;
  /** null = WebRTC unavailable (tests / old browsers): relay only. */
  rtcFactory: RtcFactory | null;
  allowRelay: () => boolean;
  /** How long fighters try P2P before falling back to the relay. */
  rtcTimeoutMs?: number;
  now?: () => number;
}

export interface ChatLine {
  name: string;
  text: string;
  system: boolean;
}

export type LinkState = 'connecting' | 'ready' | 'failed';

export interface OnlineMatch {
  info: MatchInfo;
  /** Our slot (0/1) or -1 when spectating. */
  slot: number;
  spectatorDelay: number;
  linkState: LinkState;
  transport: HybridTransport | null;
  go: boolean;
  /** Set when the server reports the end (or cancellation) of the match. */
  end: { winner: string | null; reason: MatchEndReason } | null;
  /** Spectators: received confirmed inputs not yet handed to the driver. */
  specQueue: Array<{ start: number; inputs: number[] }>;
  reported: boolean;
  createdAt: number;
  /** A match scene took ownership of the transport (it closes / lingers it). */
  claimed: boolean;
}

export type OnlineNotice = { kind: 'info' | 'error'; title: string; detail?: string };

export class OnlineService {
  readonly client: SignalingClient;
  rooms: RoomSummary[] = [];
  roomsAt = 0;
  room: RoomState | null = null;
  chat: ChatLine[] = [];
  match: OnlineMatch | null = null;
  /** Notices for the UI to toast (drained by the app). */
  notices: OnlineNotice[] = [];
  /** Bumped on every room/rooms update so scenes can refresh cheaply. */
  version = 0;
  private lingering: Array<{ pump: () => void; until: number; close: () => void }> = [];
  private readonly now: () => number;

  constructor(private readonly deps: OnlineDeps) {
    this.client = new SignalingClient(deps.socketFactory);
    this.now = deps.now ?? (() => performance.now());
    this.client.on((m) => this.onMessage(m));
    this.client.onClose((reason) => {
      this.notices.push({ kind: 'error', title: 'Disconnected from server', detail: reason });
      this.resetRoom();
      this.version++;
    });
  }

  get status(): ConnectionStatus {
    return this.client.status;
  }

  get myId(): string {
    return this.client.id;
  }

  get compat(): ClientCompat {
    return this.deps.compat;
  }

  me(): PublicMember | null {
    return this.room?.members.find((m) => m.id === this.client.id) ?? null;
  }

  isHost(): boolean {
    return !!this.room && this.room.hostId === this.client.id;
  }

  member(id: string): PublicMember | null {
    return this.room?.members.find((m) => m.id === id) ?? null;
  }

  // ------------------------------------------------------------ connection

  async connect(url: string, name: string): Promise<void> {
    this.resetRoom();
    await this.client.connect(url, name, this.deps.compat);
    this.version++;
    this.listRooms();
  }

  disconnect(): void {
    this.endMatchLocal();
    this.client.close();
    this.resetRoom();
    this.rooms = [];
    this.version++;
  }

  private resetRoom(): void {
    this.endMatchLocal();
    this.room = null;
    this.chat = [];
  }

  // ------------------------------------------------------------ lobby API

  listRooms(): void {
    this.client.send({ t: 'listRooms' });
  }

  createRoom(settings: RoomSettingsInput, stagePool: string[]): void {
    this.client.send({ t: 'createRoom', settings, stagePool });
  }

  joinRoom(code: string, password: string | null, spectate = false): void {
    this.client.send({ t: 'joinRoom', code, password, spectate });
  }

  leaveRoom(): void {
    this.client.send({ t: 'leaveRoom' });
    this.resetRoom();
    this.version++;
  }

  updateRoom(settings: RoomSettingsInput): void {
    this.client.send({ t: 'updateRoom', settings });
  }

  select(character: string, palette: string): void {
    this.client.send({ t: 'select', character, palette });
  }

  setReady(ready: boolean): void {
    this.client.send({ t: 'ready', ready });
  }

  setWantsToPlay(wants: boolean): void {
    this.client.send({ t: 'setWantsToPlay', wants });
  }

  say(text: string): void {
    this.client.send({ t: 'chat', text });
  }

  kick(id: string): void {
    this.client.send({ t: 'kick', id });
  }

  // ------------------------------------------------------------- matches

  uploadSpec(start: number, inputs: number[]): void {
    const m = this.match;
    if (m && m.slot >= 0) this.client.send({ t: 'spec', matchId: m.info.matchId, start, inputs });
  }

  reportResult(winnerSlot: number, checksum: string, frame: number, reason: MatchEndReason): void {
    const m = this.match;
    if (!m || m.slot < 0 || m.reported) return;
    m.reported = true;
    this.client.send({ t: 'matchResult', matchId: m.info.matchId, winnerSlot, checksum, frame, reason });
  }

  reportLinkStats(stats: LinkStats): void {
    this.client.send({ t: 'linkStats', stats });
  }

  /**
   * Keep servicing a finished session for a few seconds (lost final packets),
   * then close its transport.
   */
  linger(pump: () => void, close: () => void, ms = 3000): void {
    this.lingering.push({ pump, close, until: this.now() + ms });
  }

  /** Forget the current match (after its scene closed). */
  clearMatch(): void {
    const m = this.match;
    this.match = null;
    if (m && !m.claimed) m.transport?.close();
  }

  private endMatchLocal(): void {
    for (const l of this.lingering) l.close();
    this.lingering = [];
    this.match?.transport?.close();
    this.match = null;
  }

  /** Call once per tick. */
  update(): void {
    if (this.lingering.length) {
      const now = this.now();
      for (const l of this.lingering) l.pump();
      const done = this.lingering.filter((l) => now >= l.until);
      for (const l of done) l.close();
      this.lingering = this.lingering.filter((l) => now < l.until);
    }
    const m = this.match;
    if (m && m.slot >= 0 && m.linkState === 'connecting' && m.transport) {
      const t = m.transport;
      const waited = this.now() - m.createdAt;
      const rtcDone = !t.rtc || t.rtc.open || t.rtc.failed || waited > (this.deps.rtcTimeoutMs ?? 5000);
      if (rtcDone) {
        if (t.rtc?.open || this.deps.allowRelay()) {
          m.linkState = 'ready';
          const link: LinkKind = t.rtc?.open ? 'rtc' : 'relay';
          this.client.send({ t: 'peerReady', matchId: m.info.matchId, link });
        } else {
          m.linkState = 'failed';
          this.notices.push({ kind: 'error', title: 'Could not connect to opponent', detail: 'P2P failed and relay fallback is off' });
        }
      }
    }
  }

  private startMatch(info: MatchInfo, slot: number, spectatorDelay: number): void {
    // A previous match's transport is either lingering (owned by its scene) or unused.
    if (this.match && !this.match.claimed) this.match.transport?.close();
    const m: OnlineMatch = {
      info, slot, spectatorDelay, linkState: slot >= 0 ? 'connecting' : 'ready', transport: null,
      go: false, end: null, specQueue: [], reported: false, createdAt: this.now(), claimed: false,
    };
    if (slot >= 0) {
      const relay = new RelayTransport((data) => this.client.send({ t: 'relay', matchId: info.matchId, data }));
      let rtc: RtcLinkLike | null = null;
      if (this.deps.rtcFactory) {
        try {
          rtc = this.deps.rtcFactory(slot === 0, (s) => this.client.send({ t: 'signal', matchId: info.matchId, data: s }));
          void rtc.start();
        } catch {
          rtc = null;
        }
      }
      m.transport = new HybridTransport(rtc, relay, this.deps.allowRelay());
    }
    this.match = m;
  }

  // ------------------------------------------------------------- messages

  private onMessage(msg: ServerMessage): void {
    switch (msg.t) {
      case 'rooms':
        this.rooms = msg.rooms;
        this.roomsAt = this.now();
        this.version++;
        return;
      case 'room':
        this.room = msg.state;
        this.version++;
        return;
      case 'left':
        if (msg.reason !== 'left') this.notices.push({ kind: 'error', title: 'Left the room', detail: msg.reason });
        this.resetRoom();
        this.version++;
        return;
      case 'chat':
        this.chat.push({ name: msg.name, text: msg.text, system: msg.from === null });
        if (this.chat.length > 60) this.chat.shift();
        this.version++;
        return;
      case 'error':
        this.notices.push({ kind: 'error', title: errorTitle(msg.code), detail: msg.message });
        return;
      case 'matchStart':
        this.startMatch(msg.match, msg.slot, msg.spectatorDelay);
        return;
      case 'matchGo':
        if (this.match?.info.matchId === msg.matchId) this.match.go = true;
        return;
      case 'signal': {
        const t = this.match?.transport;
        if (this.match?.info.matchId === msg.matchId && t?.rtc) void t.rtc.handleSignal(msg.data as RtcSignal);
        return;
      }
      case 'relay': {
        const t = this.match?.transport;
        if (this.match?.info.matchId === msg.matchId && t) t.relay.push(msg.data);
        return;
      }
      case 'spec':
        if (this.match?.info.matchId === msg.matchId && this.match.slot < 0) this.match.specQueue.push({ start: msg.start, inputs: msg.inputs });
        return;
      case 'matchEnd':
        if (this.match?.info.matchId === msg.matchId) this.match.end = { winner: msg.winner, reason: msg.reason };
        return;
      default:
        return;
    }
  }
}

function errorTitle(code: string): string {
  switch (code) {
    case 'not_found': return 'Room not found';
    case 'full': return 'Room is full';
    case 'password': return 'Wrong password';
    case 'incompatible': return 'Incompatible content';
    case 'not_host': return 'Host only';
    case 'busy': return 'Not now';
    case 'rate_limited': return 'Slow down';
    case 'server_full': return 'Server full';
    case 'protocol': return 'Version mismatch';
    default: return 'Server error';
  }
}
