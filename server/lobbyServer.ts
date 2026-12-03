/**
 * Lobby + signaling server logic, independent of the socket library.
 *
 * One authoritative BattleRoom (src/engine/net/lobby.ts) per room. The server:
 *   - keeps the room browser, waiting line, ready states and chat,
 *   - starts matches (seed, stage, rules) when all Active Ring fighters are
 *     ready (2 for versus, 3-4 for free-for-all / teams / tag),
 *   - relays WebRTC signaling between each pair of fighters (a full mesh),
 *     and game packets when P2P fails (the "relay" fallback transport),
 *   - fans the fighters' confirmed inputs out to spectators,
 *   - holds a fighter's seat for a grace period when its connection drops
 *     mid-match, then resumes it (confirmed input log + its own inputs the
 *     others hold) or drops it for good,
 *   - reconciles every fighter's result (winner + final checksum) and
 *     applies the room's rotation rule.
 *
 * The server never simulates a match: it only routes inputs and compares the
 * results the deterministic peers report.
 */
import {
  DEFAULT_SERVER_PORT,
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  sameCompat,
  sanitizeChat,
  sanitizeName,
  type ClientCompat,
  type ClientMessage,
  type ErrorCode,
  type LinkStats,
  type MatchEndReason,
  type MatchInfo,
  type MatchRecord,
  type RoomSettingsInput,
  type RoomState,
  type RoomSummary,
  type ServerMessage,
} from '../shared/net-protocol';
import { BattleRoom, generateRoomCode, type RoomSettings, type RotationRule } from '../src/engine/net/lobby';

export { DEFAULT_SERVER_PORT };

export interface ServerSocket {
  send(text: string): void;
  close(code?: number, reason?: string): void;
}

export interface LobbyServerOptions {
  name?: string;
  maxClients?: number;
  maxRooms?: number;
  pingIntervalMs?: number;
  /** Fighters must connect to each other within this time. */
  connectTimeoutMs?: number;
  /** After the first result arrives, wait this long for the other one. */
  resultTimeoutMs?: number;
  /** Clients must say hello within this time. */
  helloTimeoutMs?: number;
  /** A fighter that loses its connection mid-match may return within this time. */
  reconnectGraceMs?: number;
  /** How long to wait for fighters to answer a 'collect' request. */
  collectTimeoutMs?: number;
  now?: () => number;
  random?: () => number;
  log?: (msg: string) => void;
}

interface Client {
  id: string;
  sock: ServerSocket;
  name: string;
  compat: ClientCompat | null;
  room: RoomEntry | null;
  pingMs: number;
  link: LinkStats | null;
  connectedAt: number;
  lastSeen: number;
  chatTimes: number[];
  /** Secret that lets a new connection reclaim this seat. */
  resume: string;
  /** Lost connection mid-match; seat held until awayAt + grace. */
  away: boolean;
  awayAt: number;
}

interface MatchReport {
  winnerTeam: number;
  checksum: string;
  frame: number;
  reason: MatchEndReason;
}

interface ActiveMatch {
  info: MatchInfo;
  createdAt: number;
  peersReady: Set<string>;
  reports: Map<number, MatchReport>;
  /** When the first result arrived (null = none yet). */
  firstReportAt: number | null;
  /** Confirmed inputs, flattened [p0, p1, p0, p1, ...] starting at frame 1. */
  log: number[];
  /** Outstanding 'collect' requests (resume or drop of a fighter slot). */
  collects: Collect[];
}

interface Collect {
  slot: number;
  purpose: 'resume' | 'drop';
  start: number;
  waiting: Set<string>;
  got: number[][];
  deadline: number;
}

interface RoomEntry {
  room: BattleRoom;
  compat: ClientCompat;
  stagePool: string[];
  match: ActiveMatch | null;
  history: MatchRecord[];
  nextMatchId: number;
}

const ROTATIONS: RotationRule[] = ['winnerStays', 'loserStays', 'fullRotation', 'random'];
const MAX_LOG_FRAMES = 60 * 60 * 20;
const CHAT_WINDOW_MS = 5000;
const CHAT_MAX_IN_WINDOW = 5;
const STALE_CLIENT_MS = 30000;

export class LobbyServer {
  readonly name: string;
  private readonly clients = new Map<string, Client>();
  private readonly rooms = new Map<string, RoomEntry>();
  private readonly opts: Required<Omit<LobbyServerOptions, 'name'>>;
  private nextClient = 1;
  private lastPing = 0;

  constructor(options: LobbyServerOptions = {}) {
    this.name = sanitizeName(options.name, 'Beatdown Server').slice(0, 32);
    this.opts = {
      maxClients: options.maxClients ?? 256,
      maxRooms: options.maxRooms ?? 64,
      pingIntervalMs: options.pingIntervalMs ?? 2000,
      connectTimeoutMs: options.connectTimeoutMs ?? 15000,
      resultTimeoutMs: options.resultTimeoutMs ?? 8000,
      helloTimeoutMs: options.helloTimeoutMs ?? 10000,
      reconnectGraceMs: options.reconnectGraceMs ?? 20000,
      collectTimeoutMs: options.collectTimeoutMs ?? 2000,
      now: options.now ?? (() => Date.now()),
      random: options.random ?? Math.random,
      log: options.log ?? (() => {}),
    };
  }

  get stats(): { clients: number; rooms: number; matches: number } {
    let matches = 0;
    for (const r of this.rooms.values()) if (r.match) matches++;
    return { clients: this.clients.size, rooms: this.rooms.size, matches };
  }

  // ------------------------------------------------------------ connections

  /** Register a new socket; returns the handlers the socket layer must call. */
  connect(sock: ServerSocket): { message(text: string): void; close(): void } {
    if (this.clients.size >= this.opts.maxClients) {
      sock.send(JSON.stringify({ t: 'error', code: 'server_full', message: 'Server is full' } satisfies ServerMessage));
      sock.close(1013, 'server full');
      return { message: () => {}, close: () => {} };
    }
    const now = this.opts.now();
    const c: Client = {
      id: `c${this.nextClient++}`,
      sock,
      name: 'Player',
      compat: null,
      room: null,
      pingMs: 0,
      link: null,
      connectedAt: now,
      lastSeen: now,
      chatTimes: [],
      resume: this.token(),
      away: false,
      awayAt: 0,
    };
    this.clients.set(c.id, c);
    // The socket handlers follow the seat: a resumed connection takes over
    // an away client's identity, so look it up through this indirection.
    let me = c;
    return {
      message: (text) => {
        me = this.onMessage(me, text);
      },
      close: () => this.disconnect(me),
    };
  }

  private token(): string {
    let t = '';
    for (let i = 0; i < 24; i++) t += 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(this.opts.random() * 36)];
    return t;
  }

  private disconnect(c: Client): void {
    if (this.clients.get(c.id) !== c) return;
    // A fighter in a running match keeps its seat for the grace period.
    const m = c.room?.match;
    const slot = m ? m.info.fighters.indexOf(c.id) : -1;
    if (m && slot >= 0 && m.info.phase === 'running' && !m.info.dropped.includes(slot) && this.opts.reconnectGraceMs > 0) {
      c.away = true;
      c.awayAt = this.opts.now();
      this.system(c.room!, `${c.name} lost connection. Waiting ${Math.round(this.opts.reconnectGraceMs / 1000)}s for them to return...`);
      this.toFighters(c.room!, { t: 'peerAway', matchId: m.info.matchId, slot, away: true, graceMs: this.opts.reconnectGraceMs }, c.id);
      this.broadcast(c.room!);
      return;
    }
    this.leaveRoom(c, 'disconnect');
    this.clients.delete(c.id);
  }

  /** Away seat expired: the fighter is gone for good. */
  private expire(c: Client): void {
    c.away = false;
    this.leaveRoom(c, 'disconnect');
    this.clients.delete(c.id);
  }

  /** Take over an away seat with a fresh connection. */
  private resumeSeat(fresh: Client, token: string): Client | null {
    const old = [...this.clients.values()].find((x) => x.away && x.resume === token);
    if (!old) return null;
    this.clients.delete(fresh.id);
    old.sock = fresh.sock;
    old.away = false;
    old.lastSeen = this.opts.now();
    old.resume = this.token();
    return old;
  }

  private send(c: Client, msg: ServerMessage): void {
    if (c.away) return;
    try {
      c.sock.send(JSON.stringify(msg));
    } catch {
      /* socket already gone; close handler cleans up */
    }
  }

  private error(c: Client, code: ErrorCode, message: string): void {
    this.send(c, { t: 'error', code, message });
  }

  /** Returns the client that owns the socket from now on (changes on resume). */
  private onMessage(c: Client, text: string): Client {
    c.lastSeen = this.opts.now();
    if (text.length > MAX_MESSAGE_BYTES) {
      this.error(c, 'bad_request', 'message too large');
      return c;
    }
    let msg: ClientMessage;
    try {
      msg = JSON.parse(text) as ClientMessage;
    } catch {
      this.error(c, 'bad_request', 'invalid JSON');
      return c;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') {
      this.error(c, 'bad_request', 'missing type');
      return c;
    }
    if (msg.t !== 'hello' && !c.compat) {
      this.error(c, 'protocol', 'say hello first');
      return c;
    }
    if (msg.t === 'hello' && typeof msg.resume === 'string' && !c.compat && msg.protocol === PROTOCOL_VERSION) {
      const back = this.resumeSeat(c, msg.resume);
      if (back) {
        this.send(back, { t: 'welcome', id: back.id, serverName: this.name, protocol: PROTOCOL_VERSION, resume: back.resume, resumed: true });
        this.afterResume(back);
        return back;
      }
    }
    try {
      this.handle(c, msg);
    } catch (e) {
      this.opts.log(`[server] ${c.id} ${msg.t}: ${(e as Error).message}`);
      this.error(c, 'bad_request', 'malformed message');
    }
    return c;
  }

  private handle(c: Client, msg: ClientMessage): void {
    switch (msg.t) {
      case 'hello': {
        if (msg.protocol !== PROTOCOL_VERSION) {
          this.error(c, 'protocol', `protocol ${msg.protocol} not supported (server speaks ${PROTOCOL_VERSION})`);
          c.sock.close(1002, 'protocol');
          return;
        }
        const compat = msg.compat;
        if (!compat || typeof compat.engineVersion !== 'string' || typeof compat.contentHash !== 'string' || typeof compat.simAddons !== 'string') {
          return this.error(c, 'bad_request', 'missing compat');
        }
        c.name = sanitizeName(msg.name);
        c.compat = { engineVersion: compat.engineVersion.slice(0, 32), contentHash: compat.contentHash.slice(0, 32), simAddons: compat.simAddons.slice(0, 512) };
        this.send(c, { t: 'welcome', id: c.id, serverName: this.name, protocol: PROTOCOL_VERSION, resume: c.resume, resumed: false });
        return;
      }
      case 'listRooms':
        this.send(c, { t: 'rooms', rooms: this.roomList(c) });
        return;
      case 'createRoom':
        this.createRoom(c, msg.settings ?? {}, Array.isArray(msg.stagePool) ? msg.stagePool : []);
        return;
      case 'joinRoom':
        this.joinRoom(c, String(msg.code ?? ''), typeof msg.password === 'string' ? msg.password : null, !!msg.spectate);
        return;
      case 'leaveRoom':
        this.leaveRoom(c, 'left');
        this.send(c, { t: 'left', reason: 'left' });
        return;
      case 'updateRoom': {
        const e = c.room;
        if (!e) return this.error(c, 'not_found', 'not in a room');
        if (e.room.hostId !== c.id) return this.error(c, 'not_host', 'only the host can change room settings');
        if (e.match) return this.error(c, 'busy', 'wait for the current match to end');
        e.room.settings = this.validateSettings(msg.settings ?? {}, e.room.settings, e.stagePool, c.name);
        this.system(e, 'Room settings updated');
        this.broadcast(e);
        return;
      }
      case 'setWantsToPlay': {
        const e = c.room;
        if (!e) return;
        if (e.match?.info.fighters.includes(c.id)) return this.error(c, 'busy', 'you are fighting');
        e.room.setWantsToPlay(c.id, !!msg.wants);
        this.broadcast(e);
        this.maybeStart(e);
        return;
      }
      case 'select': {
        const e = c.room;
        if (!e) return;
        if (e.match?.info.fighters.includes(c.id)) return this.error(c, 'busy', 'you are fighting');
        if (typeof msg.character !== 'string' || typeof msg.palette !== 'string') return this.error(c, 'bad_request', 'bad selection');
        e.room.select(c.id, msg.character.slice(0, 48), msg.palette.slice(0, 48));
        this.broadcast(e);
        return;
      }
      case 'ready': {
        const e = c.room;
        if (!e) return;
        if (e.match?.info.fighters.includes(c.id)) return;
        e.room.setReady(c.id, !!msg.ready);
        this.broadcast(e);
        this.maybeStart(e);
        return;
      }
      case 'chat': {
        const e = c.room;
        if (!e) return;
        const now = this.opts.now();
        c.chatTimes = c.chatTimes.filter((t) => now - t < CHAT_WINDOW_MS);
        if (c.chatTimes.length >= CHAT_MAX_IN_WINDOW) return this.error(c, 'rate_limited', 'slow down');
        const text = sanitizeChat(msg.text);
        if (!text) return;
        c.chatTimes.push(now);
        for (const m of e.room.members) {
          const mc = this.clients.get(m.id);
          if (mc) this.send(mc, { t: 'chat', from: c.id, name: c.name, text });
        }
        return;
      }
      case 'kick': {
        const e = c.room;
        if (!e || e.room.hostId !== c.id) return this.error(c, 'not_host', 'only the host can kick');
        const target = this.clients.get(String(msg.id));
        if (!target || target.room !== e || target === c) return;
        this.leaveRoom(target, 'forfeit');
        this.send(target, { t: 'left', reason: 'kicked by the host' });
        return;
      }
      case 'signal':
      case 'relay': {
        const route = this.route(c, msg.matchId, msg.to);
        if (route) this.send(route.to, { t: msg.t, matchId: msg.matchId, from: route.from, data: msg.data });
        return;
      }
      case 'known': {
        const m = c.room?.match;
        if (!m || m.info.matchId !== msg.matchId || !Array.isArray(msg.inputs)) return;
        const col = m.collects.find((x) => x.slot === msg.slot && x.waiting.has(c.id));
        if (!col) return;
        col.waiting.delete(c.id);
        const skip = col.start - (msg.start | 0);
        if (skip >= 0) col.got.push(msg.inputs.slice(skip, skip + 600).map((v) => Number(v) & 0xffff));
        if (col.waiting.size === 0) this.finishCollect(c.room!, col);
        return;
      }
      case 'peerReady': {
        const e = c.room;
        const m = e?.match;
        if (!e || !m || m.info.matchId !== msg.matchId || !m.info.fighters.includes(c.id)) return;
        m.peersReady.add(c.id);
        if (m.info.phase === 'connecting' && m.info.fighters.every((id) => m.peersReady.has(id))) {
          m.info.phase = 'running';
          for (const id of m.info.fighters) {
            const fc = this.clients.get(id);
            if (fc) this.send(fc, { t: 'matchGo', matchId: m.info.matchId });
          }
          this.broadcast(e);
        }
        return;
      }
      case 'spec':
        this.onSpec(c, msg.matchId, msg.start, msg.inputs);
        return;
      case 'matchResult': {
        const e = c.room;
        const m = e?.match;
        if (!e || !m || m.info.matchId !== msg.matchId) return;
        const slot = m.info.fighters.indexOf(c.id);
        if (slot < 0 || m.reports.has(slot) || m.info.dropped.includes(slot)) return;
        const reasons: MatchEndReason[] = ['ko', 'forfeit', 'disconnect', 'desync', 'timeout'];
        const reason = reasons.includes(msg.reason) ? msg.reason : 'ko';
        if (reason === 'forfeit' && this.liveSlots(m).length > 2) {
          // Conceding a bigger ring: you drop out, everyone else plays on.
          this.system(e, `${c.name} forfeited`);
          this.dropSlot(e, slot);
          return;
        }
        // You can only concede for yourself, or claim the win when the others vanished.
        const myTeam = m.info.teams[slot] ?? slot;
        const otherTeam = m.info.teams.find((t, i) => t !== myTeam && !m.info.dropped.includes(i)) ?? -1;
        const winnerTeam = reason === 'forfeit' ? otherTeam : reason === 'disconnect' ? myTeam : Number.isInteger(msg.winnerTeam) ? msg.winnerTeam : -1;
        m.reports.set(slot, {
          winnerTeam,
          checksum: String(msg.checksum ?? '').slice(0, 16),
          frame: msg.frame | 0,
          reason,
        });
        if (m.firstReportAt === null) m.firstReportAt = this.opts.now();
        if (m.reports.size >= this.liveSlots(m).length || msg.reason === 'forfeit') this.resolve(e);
        return;
      }
      case 'linkStats': {
        const s = msg.stats;
        if (!s || (s.kind !== 'rtc' && s.kind !== 'relay')) return;
        c.link = {
          kind: s.kind,
          pingMs: clampInt(s.pingMs, 0, 9999),
          avgRollback: Math.max(0, Math.min(99, Math.round(Number(s.avgRollback) * 10) / 10 || 0)),
          maxRollback: clampInt(s.maxRollback, 0, 99),
          stalls: clampInt(s.stalls, 0, 999999),
        };
        return;
      }
      case 'pong':
        if (typeof msg.at === 'number') c.pingMs = Math.max(0, Math.min(9999, Math.round(this.opts.now() - msg.at)));
        return;
      default:
        this.error(c, 'bad_request', `unknown message type`);
    }
  }

  // ------------------------------------------------------------------ rooms

  private roomList(c: Client): RoomSummary[] {
    const out: RoomSummary[] = [];
    for (const e of this.rooms.values()) {
      const s = e.room.settings;
      if (s.visibility !== 'public') continue;
      out.push({
        code: s.code,
        name: s.name,
        hostName: e.room.get(e.room.hostId)?.name ?? '?',
        members: e.room.members.length,
        maxPlayers: s.maxPlayers,
        rotation: s.rotation,
        stage: s.stage,
        locked: !!s.password,
        inMatch: !!e.match,
        compatible: !!c.compat && sameCompat(c.compat, e.compat),
      });
    }
    return out.sort((a, b) => Number(b.compatible) - Number(a.compatible) || b.members - a.members || a.name.localeCompare(b.name));
  }

  private validateSettings(input: RoomSettingsInput, base: RoomSettings, stagePool: string[], hostName: string): RoomSettings {
    const s: RoomSettings = { ...base };
    if (input.name !== undefined) s.name = sanitizeName(input.name, `${hostName} Arena`).slice(0, 24);
    if (input.password !== undefined) s.password = typeof input.password === 'string' && input.password.length ? input.password.slice(0, 16) : null;
    if (input.visibility === 'public' || input.visibility === 'private') s.visibility = input.visibility;
    if (input.maxPlayers !== undefined) s.maxPlayers = clampInt(input.maxPlayers, 2, 8);
    if (input.ringSize !== undefined) s.ringSize = clampInt(input.ringSize, 2, 4) as 2 | 3 | 4;
    if (input.ringRules === 'ffa' || input.ringRules === 'teams' || input.ringRules === 'tag') s.ringRules = input.ringRules;
    s.maxPlayers = Math.max(s.maxPlayers, s.ringSize);
    if (input.rotation !== undefined && ROTATIONS.includes(input.rotation)) s.rotation = input.rotation;
    if (input.stage !== undefined && (input.stage === 'random' || stagePool.includes(input.stage))) s.stage = input.stage;
    if (input.roundsToWin !== undefined) s.roundsToWin = clampInt(input.roundsToWin, 1, 5);
    if (input.roundSeconds !== undefined) s.roundSeconds = input.roundSeconds === 0 ? 0 : clampInt(input.roundSeconds, 30, 99);
    if (input.competitive !== undefined) s.competitive = !!input.competitive;
    if (input.winCap !== undefined) s.winCap = clampInt(input.winCap, 0, 10);
    if (input.spectatorDelayFrames !== undefined) s.spectatorDelayFrames = clampInt(input.spectatorDelayFrames, 0, 600);
    return s;
  }

  private createRoom(c: Client, input: RoomSettingsInput, stagePoolRaw: unknown[]): void {
    if (this.rooms.size >= this.opts.maxRooms) return this.error(c, 'server_full', 'too many rooms on this server');
    const stagePool = stagePoolRaw.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 48)).slice(0, 64);
    if (!stagePool.length) return this.error(c, 'bad_request', 'stage pool is empty');
    this.leaveRoom(c, 'left');
    let code = '';
    do code = generateRoomCode(this.opts.random);
    while (this.rooms.has(code));
    const defaults: RoomSettings = {
      code,
      name: `${c.name} Arena`,
      password: null,
      visibility: 'public',
      maxPlayers: 8,
      ringSize: 2,
      ringRules: 'ffa',
      rotation: 'winnerStays',
      stage: 'random',
      roundsToWin: 2,
      roundSeconds: 99,
      competitive: false,
      winCap: 0,
      spectatorDelayFrames: 90,
    };
    const settings = this.validateSettings(input, defaults, stagePool, c.name);
    const entry: RoomEntry = { room: new BattleRoom(settings, c.id, this.opts.random), compat: c.compat!, stagePool, match: null, history: [], nextMatchId: 1 };
    this.rooms.set(code, entry);
    entry.room.join(c.id, c.name, settings.password, true);
    c.room = entry;
    this.opts.log(`[server] room ${code} created by ${c.name}`);
    this.system(entry, `${c.name} opened the room`);
    this.broadcast(entry);
  }

  private joinRoom(c: Client, codeRaw: string, password: string | null, spectate: boolean): void {
    const code = codeRaw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const e = this.rooms.get(code);
    if (!e) return this.error(c, 'not_found', `room ${code || '?'} not found`);
    if (c.room === e) return this.broadcast(e);
    if (!sameCompat(c.compat!, e.compat)) {
      return this.error(c, 'incompatible', 'different game version, content or sim add-ons than this room');
    }
    const res = e.room.join(c.id, c.name, password, !spectate);
    if (!res.ok) return this.error(c, res.reason === 'room full' ? 'full' : res.reason === 'wrong password' ? 'password' : 'bad_request', res.reason ?? 'cannot join');
    this.leaveRoom(c, 'left');
    c.room = e;
    this.system(e, `${c.name} joined${spectate ? ' the stands' : ''}`);
    this.broadcast(e);
    // Late spectators: catch up from the start of the running match.
    const m = e.match;
    if (m) {
      this.send(c, { t: 'matchStart', match: m.info, slot: -1, spectatorDelay: e.room.settings.spectatorDelayFrames });
      if (m.log.length) this.send(c, { t: 'spec', matchId: m.info.matchId, start: 1, inputs: m.log });
    }
    this.maybeStart(e);
  }

  private leaveRoom(c: Client, why: 'left' | 'disconnect' | 'forfeit'): void {
    const e = c.room;
    if (!e) return;
    c.room = null;
    const m = e.match;
    const slot = m ? m.info.fighters.indexOf(c.id) : -1;
    if (m && slot >= 0 && !m.info.dropped.includes(slot)) {
      if (m.info.phase !== 'running') this.endMatch(e, [], 'aborted', c.id);
      else if (this.liveSlots(m).length > 2) this.dropSlot(e, slot);
      else {
        // Leaving a 1v1 mid-match hands the win to the opponent.
        const other = m.info.fighters.filter((id, i) => id !== c.id && !m.info.dropped.includes(i));
        this.endMatch(e, other, why === 'disconnect' ? 'disconnect' : 'forfeit', c.id);
      }
    }
    e.room.leave(c.id);
    if (e.room.members.length === 0) {
      this.rooms.delete(e.room.settings.code);
      this.opts.log(`[server] room ${e.room.settings.code} closed`);
      return;
    }
    this.system(e, `${c.name} ${why === 'disconnect' ? 'disconnected' : 'left'}`);
    this.broadcast(e);
    this.maybeStart(e);
  }

  private system(e: RoomEntry, text: string): void {
    for (const m of e.room.members) {
      const mc = this.clients.get(m.id);
      if (mc) this.send(mc, { t: 'chat', from: null, name: '*', text });
    }
  }

  roomState(e: RoomEntry): RoomState {
    const { password, ...pub } = e.room.settings;
    return {
      code: pub.code,
      hostId: e.room.hostId,
      settings: { ...pub, hasPassword: !!password },
      members: e.room.members.map((m) => {
        const c = this.clients.get(m.id);
        return {
          id: m.id,
          name: m.name,
          role: m.role,
          character: m.character,
          palette: m.palette,
          ready: m.ready,
          wantsToPlay: m.wantsToPlay,
          wins: m.wins,
          streak: m.streak,
          pingMs: c?.pingMs ?? 0,
          link: c?.link ?? null,
          away: c?.away ?? false,
        };
      }),
      active: [...e.room.active],
      queue: [...e.room.queue],
      match: e.match ? { ...e.match.info, dropped: [...e.match.info.dropped] } : null,
      history: e.history.slice(-10),
    };
  }

  private broadcast(e: RoomEntry): void {
    const state = this.roomState(e);
    const text = JSON.stringify({ t: 'room', state } satisfies ServerMessage);
    for (const m of e.room.members) {
      const c = this.clients.get(m.id);
      if (!c) continue;
      try {
        c.sock.send(text);
      } catch {
        /* ignore */
      }
    }
  }

  // ---------------------------------------------------------------- matches

  private maybeStart(e: RoomEntry): void {
    if (e.match || !e.room.canStart()) return;
    const fighters = e.room.start();
    if (!fighters) return;
    const s = e.room.settings;
    const stage = s.stage === 'random' ? e.stagePool[Math.floor(this.opts.random() * e.stagePool.length)]! : s.stage;
    const members = fighters.map((id) => e.room.get(id)!);
    const n = fighters.length;
    const rules = n === 2 ? 'versus' : n === 4 && s.ringRules !== 'ffa' ? s.ringRules : 'ffa';
    const info: MatchInfo = {
      matchId: e.nextMatchId++,
      fighters,
      names: members.map((m) => m.name),
      characters: members.map((m) => m.character!),
      palettes: members.map((m) => m.palette ?? 'default'),
      stage,
      seed: Math.floor(this.opts.random() * 0x7fffffff),
      roundsToWin: s.roundsToWin,
      roundSeconds: s.roundSeconds,
      competitive: s.competitive,
      rules,
      // Teams / tag: fighters 1+2 against 3+4.
      teams: fighters.map((_, i) => (rules === 'teams' || rules === 'tag' ? (i < 2 ? 0 : 1) : i)),
      phase: 'connecting',
      dropped: [],
    };
    e.match = { info, createdAt: this.opts.now(), peersReady: new Set(), reports: new Map(), firstReportAt: null, log: [], collects: [] };
    this.opts.log(`[server] room ${s.code} match ${info.matchId}: ${info.names.join(' vs ')} on ${stage} (${rules})`);
    for (const m of e.room.members) {
      const c = this.clients.get(m.id);
      if (c) this.send(c, { t: 'matchStart', match: info, slot: fighters.indexOf(m.id), spectatorDelay: s.spectatorDelayFrames });
    }
    this.broadcast(e);
  }

  /** Signal / relay routing between two fighters of the same match. */
  private route(c: Client, matchId: number, to: unknown): { to: Client; from: number } | null {
    const m = c.room?.match;
    if (!m || m.info.matchId !== matchId) return null;
    const from = m.info.fighters.indexOf(c.id);
    if (from < 0 || !Number.isInteger(to) || to === from) return null;
    const id = m.info.fighters[to as number];
    const dest = id ? this.clients.get(id) : undefined;
    return dest ? { to: dest, from } : null;
  }

  /** Fighter slots still in the match (not dropped). */
  private liveSlots(m: ActiveMatch): number[] {
    return m.info.fighters.map((_, i) => i).filter((i) => !m.info.dropped.includes(i));
  }

  private toFighters(e: RoomEntry, msg: ServerMessage, except?: string): void {
    const m = e.match;
    if (!m) return;
    m.info.fighters.forEach((id, i) => {
      if (id === except || m.info.dropped.includes(i)) return;
      const fc = this.clients.get(id);
      if (fc) this.send(fc, msg);
    });
  }

  /**
   * Ask the other connected fighters for the inputs they hold for `slot`
   * beyond the confirmed log, then resume or drop that slot with them.
   */
  private startCollect(e: RoomEntry, slot: number, purpose: Collect['purpose']): void {
    const m = e.match!;
    const width = m.info.fighters.length;
    const start = m.log.length / width + 1;
    const waiting = new Set<string>();
    m.info.fighters.forEach((id, i) => {
      const fc = this.clients.get(id);
      if (i === slot || m.info.dropped.includes(i) || !fc || fc.away) return;
      waiting.add(id);
    });
    const col: Collect = { slot, purpose, start, waiting, got: [], deadline: this.opts.now() + this.opts.collectTimeoutMs };
    m.collects = m.collects.filter((x) => x.slot !== slot);
    m.collects.push(col);
    if (!waiting.size) return this.finishCollect(e, col);
    for (const id of waiting) this.send(this.clients.get(id)!, { t: 'collect', matchId: m.info.matchId, slot, start });
  }

  private finishCollect(e: RoomEntry, col: Collect): void {
    const m = e.match;
    if (!m) return;
    m.collects = m.collects.filter((x) => x !== col);
    // Every fighter got the same inputs from the source: take the longest view.
    const len = Math.max(0, ...col.got.map((g) => g.length));
    const merged: number[] = [];
    for (let k = 0; k < len; k++) merged.push(col.got.find((g) => k < g.length)![k]!);
    if (col.purpose === 'drop') {
      if (!m.info.dropped.includes(col.slot)) m.info.dropped.push(col.slot);
      // Lead with the slot's last confirmed inputs from the log too, for a
      // fighter that lost some of those packets before the source vanished.
      const width = m.info.fighters.length;
      const from = Math.max(1, col.start - 240);
      const tail: number[] = [];
      for (let f = from; f < col.start; f++) tail.push(m.log[(f - 1) * width + col.slot] ?? 0);
      this.toFighters(e, { t: 'peerDropped', matchId: m.info.matchId, slot: col.slot, start: from, inputs: tail.concat(merged) });
      this.afterDrop(e);
      return;
    }
    const c = this.clients.get(m.info.fighters[col.slot]!);
    if (!c || c.away) return;
    this.toFighters(e, { t: 'peerAway', matchId: m.info.matchId, slot: col.slot, away: false, graceMs: 0 }, c.id);
    this.send(c, { t: 'matchResume', match: { ...m.info, dropped: [...m.info.dropped] }, slot: col.slot, log: m.log, own: { start: col.start, inputs: merged } });
    this.system(e, `${c.name} is back!`);
    this.broadcast(e);
  }

  /** A fighter slot leaves a running 3-4 fighter match for good. */
  private dropSlot(e: RoomEntry, slot: number): void {
    const m = e.match!;
    if (m.info.dropped.includes(slot) || m.collects.some((x) => x.slot === slot && x.purpose === 'drop')) return;
    m.reports.delete(slot);
    this.startCollect(e, slot, 'drop');
  }

  /** When only one team is left standing, it wins without a fight. */
  private afterDrop(e: RoomEntry): void {
    const m = e.match!;
    const live = this.liveSlots(m);
    const teams = new Set(live.map((i) => m.info.teams[i]));
    if (teams.size <= 1) return this.endMatch(e, live.map((i) => m.info.fighters[i]!), 'disconnect');
    this.broadcast(e);
    if (m.reports.size >= live.length) this.resolve(e);
  }

  /** A fighter reclaimed its seat: hand it the match back (or the stands). */
  private afterResume(c: Client): void {
    const e = c.room;
    if (!e) return;
    const m = e.match;
    const slot = m ? m.info.fighters.indexOf(c.id) : -1;
    this.broadcast(e);
    if (!m) return;
    if (slot >= 0 && !m.info.dropped.includes(slot)) return this.startCollect(e, slot, 'resume');
    this.send(c, { t: 'matchStart', match: m.info, slot: -1, spectatorDelay: e.room.settings.spectatorDelayFrames });
    if (m.log.length) this.send(c, { t: 'spec', matchId: m.info.matchId, start: 1, inputs: m.log });
  }

  private onSpec(c: Client, matchId: number, start: number, inputs: number[]): void {
    const e = c.room;
    const m = e?.match;
    if (!e || !m || m.info.matchId !== matchId || !m.info.fighters.includes(c.id)) return;
    if (!Array.isArray(inputs) || !Number.isInteger(start) || start < 1) return;
    const width = m.info.fighters.length;
    const have = m.log.length / width;
    const frames = Math.floor(inputs.length / width);
    // Append only the part that extends the log contiguously (both fighters upload).
    if (start > have + 1 || start + frames - 1 <= have || have + frames > MAX_LOG_FRAMES) return;
    const skip = have + 1 - start;
    const fresh = inputs.slice(skip * width, frames * width).map((v) => v & 0xffff);
    for (const v of fresh) m.log.push(v);
    const msg: ServerMessage = { t: 'spec', matchId, start: have + 1, inputs: fresh };
    for (const mem of e.room.members) {
      if (m.info.fighters.includes(mem.id)) continue;
      const mc = this.clients.get(mem.id);
      if (mc) this.send(mc, msg);
    }
  }

  private resolve(e: RoomEntry): void {
    const m = e.match;
    if (!m) return;
    const reps = [...m.reports.values()];
    if (!reps.length) return this.endMatch(e, [], 'timeout');
    const teamWinners = (team: number) => m.info.fighters.filter((_, i) => team >= 0 && m.info.teams[i] === team && !m.info.dropped.includes(i));
    // A fighter conceding a 1v1 ends the match at once.
    const forfeit = reps.find((r) => r.reason === 'forfeit');
    if (forfeit) return this.endMatch(e, teamWinners(forfeit.winnerTeam), 'forfeit');
    if (reps.some((r) => r.reason === 'desync')) return this.endMatch(e, [], 'desync');
    const kos = reps.filter((r) => r.reason === 'ko');
    if (kos.length) {
      // Every peer simulated the same match: same winner AND same final state.
      const a = kos[0]!;
      if (kos.some((b) => b.checksum !== a.checksum || b.winnerTeam !== a.winnerTeam)) return this.endMatch(e, [], 'desync');
      return this.endMatch(e, teamWinners(a.winnerTeam), 'ko');
    }
    // Only "the others went silent" claims: the server already holds seats
    // for dropped connections, so silent peers that are still connected
    // mean the fighters lost each other (no contest).
    if (reps.length > 1) return this.endMatch(e, [], 'aborted');
    const claimTeam = reps[0]!.winnerTeam;
    const accused = m.info.fighters.filter((id, i) => m.info.teams[i] !== claimTeam && !m.info.dropped.includes(i));
    if (accused.some((id) => {
      const ac = this.clients.get(id);
      return ac && !ac.away && this.opts.now() - ac.lastSeen < 5000;
    })) return this.endMatch(e, [], 'aborted');
    this.endMatch(e, teamWinners(claimTeam), 'disconnect');
  }

  private endMatch(e: RoomEntry, winners: string[], reason: MatchEndReason, leaver?: string): void {
    const m = e.match;
    if (!m) return;
    e.match = null;
    if (reason === 'desync' || reason === 'aborted') e.room.abortMatch();
    else e.room.finishMatch(winners);
    const winnerNames = winners.map((w) => m.info.names[m.info.fighters.indexOf(w)] ?? '?');
    e.history.push({
      matchId: m.info.matchId,
      names: m.info.names,
      characters: m.info.characters,
      winner: winnerNames.length ? winnerNames.join(' & ') : null,
      reason,
    });
    if (e.history.length > 20) e.history.shift();
    const winner = winners[0] ?? null;
    const msg: ServerMessage = { t: 'matchEnd', matchId: m.info.matchId, winner, winners, reason };

    for (const mem of e.room.members) {
      if (mem.id === leaver) continue;
      const c = this.clients.get(mem.id);
      if (c) this.send(c, msg);
    }
    this.opts.log(`[server] room ${e.room.settings.code} match ${m.info.matchId} ended: ${reason}${winners.length ? ` (${winners.join(', ')})` : ''}`);
    if (leaver === undefined) {
      this.broadcast(e);
      this.maybeStart(e);
    }
    // Seats held for away fighters are released with the match.
    for (const id of m.info.fighters) {
      const ac = this.clients.get(id);
      if (ac?.away) this.expire(ac);
    }
  }

  // ------------------------------------------------------------------ timers

  /** Drive timeouts and pings; call every ~250-500 ms. */
  tick(): void {
    const now = this.opts.now();
    for (const e of [...this.rooms.values()]) {
      const m = e.match;
      if (!m) continue;
      if (m.info.phase === 'connecting' && now - m.createdAt > this.opts.connectTimeoutMs) {
        this.system(e, 'Fighters could not connect; match cancelled');
        this.endMatch(e, [], 'aborted');
        continue;
      }
      for (const col of [...m.collects]) if (now >= col.deadline) this.finishCollect(e, col);
      if (e.match === m && m.firstReportAt !== null && now - m.firstReportAt > this.opts.resultTimeoutMs) this.resolve(e);
    }
    for (const c of [...this.clients.values()]) {
      if (c.away) {
        if (now - c.awayAt > this.opts.reconnectGraceMs) {
          const e = c.room;
          if (e) this.system(e, `${c.name} did not come back`);
          this.expire(c);
        }
        continue;
      }
      if (!c.compat && now - c.connectedAt > this.opts.helloTimeoutMs) {
        c.sock.close(1008, 'no hello');
        this.disconnect(c);
      } else if (now - c.lastSeen > STALE_CLIENT_MS) {
        c.sock.close(1001, 'timeout');
        this.disconnect(c);
      }
    }
    if (now - this.lastPing >= this.opts.pingIntervalMs) {
      this.lastPing = now;
      for (const c of this.clients.values()) if (c.compat) this.send(c, { t: 'ping', at: now });
      for (const e of this.rooms.values()) this.broadcast(e);
    }
  }
}

function clampInt(v: unknown, lo: number, hi: number): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
}
