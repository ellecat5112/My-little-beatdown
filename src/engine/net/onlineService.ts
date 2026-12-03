/**
 * OnlineService: client-side state for online play, independent of the UI.
 *
 *   - connection to a lobby server (SignalingClient)
 *   - room browser list, current room state, chat log
 *   - match setup: when the server starts a match, every pair of fighters
 *     tries a WebRTC DataChannel (with the server relaying offer/answer/ICE)
 *     and falls back to relaying game packets through the server; then they
 *     report "peerReady" and wait for "matchGo". 3-4 fighter rings form a
 *     full mesh (MeshTransport of one HybridTransport per other fighter)
 *   - reconnect: if the server connection drops mid-match, reconnect with
 *     the resume token while the match waits; the server hands the match
 *     back (or drops us), and the other fighters re-link to us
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
import { MeshTransport, type Transport } from './transport';

export type RtcFactory = (offerer: boolean, sendSignal: (s: RtcSignal) => void) => RtcLinkLike;

export interface OnlineDeps {
  compat: ClientCompat;
  socketFactory?: SocketFactory;
  /** null = WebRTC unavailable (tests / old browsers): relay only. */
  rtcFactory: RtcFactory | null;
  allowRelay: () => boolean;
  /** How long fighters try P2P before falling back to the relay. */
  rtcTimeoutMs?: number;
  /** How long to keep trying to get back into a running match after losing the server. */
  reconnectMs?: number;
  now?: () => number;
  /** Remember the resume token across restarts (e.g. localStorage); optional. */
  store?: { get(): string | null; set(v: string | null): void };
}

export interface ChatLine {
  name: string;
  text: string;
  system: boolean;
}

export type LinkState = 'connecting' | 'ready' | 'failed';

/** Hooks a running match driver registers so the service can reach its rollback session. */
export interface MatchSessionHooks {
  /** Inputs we hold for `slot` from `start` (server 'collect'). */
  known(slot: number, start: number): number[];
  dropped(slot: number, start: number, inputs: number[]): void;
  /** The fighter in `slot` came back with a fresh session. */
  back(slot: number): void;
}

export interface OnlineMatch {
  info: MatchInfo;
  /** Our fighter slot, or -1 when spectating. */
  slot: number;
  spectatorDelay: number;
  linkState: LinkState;
  /** Everyone else (2 fighters: the one HybridTransport; more: a mesh). */
  transport: Transport | null;
  /** Per other fighter slot. */
  links: Map<number, HybridTransport>;
  /** Fighter slots whose connection dropped (server is holding their seat). */
  away: Map<number, { since: number; graceMs: number }>;
  /** Set when we come back into this match after a reconnect with a fresh session. */
  resume: { log: number[]; own: { start: number; inputs: number[] } } | null;
  /** Registered by the driver that runs this match. */
  hooks: MatchSessionHooks | null;
  /** Drops that arrived before the driver registered. */
  pendingDrops: Array<{ slot: number; start: number; inputs: number[] }>;
  go: boolean;
  /** Set when the server reports the end (or cancellation) of the match. */
  end: { winner: string | null; winners: string[]; reason: MatchEndReason } | null;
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
  private resumeToken: string | null = null;
  private lastName = '';
  /** Trying to get back to the server mid-match. */
  reconnecting: { since: number; nextTry: number; attempts: number } | null = null;

  constructor(private readonly deps: OnlineDeps) {
    this.client = new SignalingClient(deps.socketFactory);
    this.now = deps.now ?? (() => performance.now());
    this.client.on((m) => this.onMessage(m));
    this.client.onClose((reason) => {
      const m = this.match;
      if (m && m.slot >= 0 && m.go && !m.end && this.resumeToken) {
        // Keep the match: the server holds our seat for a while.
        this.reconnecting = { since: this.now(), nextTry: this.now() + 500, attempts: 0 };
        this.notices.push({ kind: 'error', title: 'Connection lost', detail: 'Reconnecting...' });
        this.version++;
        return;
      }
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
    this.lastName = name;
    // A token saved by a previous run lets us back into a match we dropped out of.
    const saved = this.deps.store?.get() ?? null;
    await this.client.connect(url, name, this.deps.compat, 6000, saved);
    this.resumeToken = this.client.resumeToken;
    this.deps.store?.set(this.resumeToken);
    this.version++;
    this.listRooms();
  }

  private async tryReconnect(): Promise<void> {
    const r = this.reconnecting;
    if (!r) return;
    r.attempts++;
    try {
      await this.client.connect(this.client.url, this.lastName, this.deps.compat, 4000, this.resumeToken);
    } catch {
      if (this.reconnecting === r) r.nextTry = this.now() + 1500;
      return;
    }
    this.reconnecting = null;
    this.resumeToken = this.client.resumeToken;
    this.deps.store?.set(this.resumeToken);
    if (!this.client.resumed) {
      // Too late: the server gave our seat away.
      this.notices.push({ kind: 'error', title: 'Could not return to the match', detail: 'Your seat was released' });
      this.resetRoom();
    } else this.notices.push({ kind: 'info', title: 'Reconnected' });
    this.version++;
  }

  disconnect(): void {
    this.reconnecting = null;
    this.deps.store?.set(null);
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

  reportResult(winnerTeam: number, checksum: string, frame: number, reason: MatchEndReason): void {
    const m = this.match;
    if (!m || m.slot < 0 || m.reported) return;
    m.reported = true;
    this.client.send({ t: 'matchResult', matchId: m.info.matchId, winnerTeam, checksum, frame, reason });
  }

  /** The driver running the current match registers here (collect / drop / back). */
  attach(m: OnlineMatch, hooks: MatchSessionHooks): void {
    m.hooks = hooks;
    for (const d of m.pendingDrops.splice(0)) hooks.dropped(d.slot, d.start, d.inputs);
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
    const rc = this.reconnecting;
    if (rc) {
      if (this.now() - rc.since > (this.deps.reconnectMs ?? 20000)) {
        this.reconnecting = null;
        this.notices.push({ kind: 'error', title: 'Disconnected from server', detail: 'Could not reconnect' });
        this.resetRoom();
        this.version++;
      } else if (this.now() >= rc.nextTry && this.client.status !== 'connecting') {
        rc.nextTry = Infinity;
        void this.tryReconnect();
      }
    }
    if (this.lingering.length) {
      const now = this.now();
      for (const l of this.lingering) l.pump();
      const done = this.lingering.filter((l) => now >= l.until);
      for (const l of done) l.close();
      this.lingering = this.lingering.filter((l) => now < l.until);
    }
    const m = this.match;
    if (m && m.slot >= 0 && m.linkState === 'connecting' && m.transport) {
      const waited = this.now() - m.createdAt;
      const links = [...m.links.values()];
      const rtcDone = links.every((t) => !t.rtc || t.rtc.open || t.rtc.failed) || waited > (this.deps.rtcTimeoutMs ?? 5000);
      if (rtcDone) {
        const allRtc = links.every((t) => t.rtc?.open);
        if (allRtc || this.deps.allowRelay()) {
          m.linkState = 'ready';
          const link: LinkKind = allRtc ? 'rtc' : 'relay';
          this.client.send({ t: 'peerReady', matchId: m.info.matchId, link });
        } else {
          m.linkState = 'failed';
          this.notices.push({ kind: 'error', title: 'Could not connect to opponent', detail: 'P2P failed and relay fallback is off' });
        }
      }
    }
  }

  /** P2P link to another fighter: the lower slot makes the offer. */
  private makeRtc(m: OnlineMatch, peer: number): RtcLinkLike | null {
    if (!this.deps.rtcFactory) return null;
    try {
      const rtc = this.deps.rtcFactory(m.slot < peer, (s) => this.client.send({ t: 'signal', matchId: m.info.matchId, to: peer, data: s }));
      void rtc.start();
      return rtc;
    } catch {
      return null;
    }
  }

  private buildLinks(m: OnlineMatch): void {
    for (let peer = 0; peer < m.info.fighters.length; peer++) {
      if (peer === m.slot || m.info.dropped.includes(peer)) continue;
      const relay = new RelayTransport((data) => this.client.send({ t: 'relay', matchId: m.info.matchId, to: peer, data }));
      m.links.set(peer, new HybridTransport(this.makeRtc(m, peer), relay, this.deps.allowRelay()));
    }
    // A 1v1 keeps the plain two-party transport; bigger rings use the mesh.
    m.transport = m.info.fighters.length === 2 && m.links.size === 1 ? [...m.links.values()][0]! : new MeshTransport(new Map(m.links));
  }

  /** Re-negotiate P2P with a fighter (after it or we reconnected); relay covers the gap. */
  private relink(m: OnlineMatch, peer: number): void {
    m.links.get(peer)?.replaceRtc(this.makeRtc(m, peer));
  }

  /** Link kind for the HUD: relay if any link is relayed. */
  linkKind(m: OnlineMatch): LinkKind {
    return [...m.links.values()].every((t) => t.kind === 'rtc') ? 'rtc' : 'relay';
  }

  private newMatch(info: MatchInfo, slot: number, spectatorDelay: number): OnlineMatch {
    return {
      info, slot, spectatorDelay, linkState: slot >= 0 ? 'connecting' : 'ready', transport: null, links: new Map(),
      away: new Map(), resume: null, hooks: null, pendingDrops: [],
      go: false, end: null, specQueue: [], reported: false, createdAt: this.now(), claimed: false,
    };
  }

  private startMatch(info: MatchInfo, slot: number, spectatorDelay: number): void {
    // A previous match's transport is either lingering (owned by its scene) or unused.
    if (this.match && !this.match.claimed) this.match.transport?.close();
    const m = this.newMatch(info, slot, spectatorDelay);
    if (slot >= 0) this.buildLinks(m);
    this.match = m;
  }

  /** Back in a running match after a reconnect. */
  private resumeMatch(info: MatchInfo, slot: number, log: number[], own: { start: number; inputs: number[] }): void {
    const cur = this.match;
    if (cur && cur.info.matchId === info.matchId && cur.slot === slot) {
      // Same game session: our rollback state is intact, only re-link.
      cur.info = info;
      cur.away.clear();
      for (const peer of cur.links.keys()) this.relink(cur, peer);
      return;
    }
    if (cur && !cur.claimed) cur.transport?.close();
    const m = this.newMatch(info, slot, 0);
    m.resume = { log, own };
    m.go = true;
    m.linkState = 'ready';
    this.buildLinks(m);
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
      case 'matchResume':
        this.resumeMatch(msg.match, msg.slot, msg.log, msg.own);
        return;
      case 'matchGo':
        if (this.match?.info.matchId === msg.matchId) {
          this.match.go = true;
          this.match.info.phase = 'running';
        }
        return;
      case 'signal': {
        const t = this.match?.info.matchId === msg.matchId ? this.match.links.get(msg.from) : undefined;
        if (t?.rtc) void t.rtc.handleSignal(msg.data as RtcSignal);
        return;
      }
      case 'relay': {
        const t = this.match?.info.matchId === msg.matchId ? this.match.links.get(msg.from) : undefined;
        if (t) t.relay.push(msg.data);
        return;
      }
      case 'peerAway': {
        const m = this.match;
        if (m?.info.matchId !== msg.matchId) return;
        if (msg.away) m.away.set(msg.slot, { since: this.now(), graceMs: msg.graceMs });
        else {
          m.away.delete(msg.slot);
          // It may be a brand-new session: re-send everything, re-link P2P.
          m.hooks?.back(msg.slot);
          if (m.links.has(msg.slot)) this.relink(m, msg.slot);
        }
        return;
      }
      case 'collect': {
        const m = this.match;
        if (m?.info.matchId !== msg.matchId || m.slot < 0) return;
        const inputs = m.hooks ? m.hooks.known(msg.slot, msg.start) : [];
        this.client.send({ t: 'known', matchId: msg.matchId, slot: msg.slot, start: msg.start, inputs });
        return;
      }
      case 'peerDropped': {
        const m = this.match;
        if (m?.info.matchId !== msg.matchId) return;
        m.away.delete(msg.slot);
        if (!m.info.dropped.includes(msg.slot)) m.info.dropped.push(msg.slot);
        if (m.hooks) m.hooks.dropped(msg.slot, msg.start, msg.inputs);
        else m.pendingDrops.push({ slot: msg.slot, start: msg.start, inputs: msg.inputs });
        return;
      }
      case 'spec':
        if (this.match?.info.matchId === msg.matchId && this.match.slot < 0) this.match.specQueue.push({ start: msg.start, inputs: msg.inputs });
        return;
      case 'matchEnd':
        if (this.match?.info.matchId === msg.matchId) this.match.end = { winner: msg.winner, winners: msg.winners ?? (msg.winner ? [msg.winner] : []), reason: msg.reason };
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
