/**
 * Lobby + signaling server logic, independent of the socket library.
 *
 * One authoritative BattleRoom (src/engine/net/lobby.ts) per room. The server:
 *   - keeps the room browser, waiting line, ready states and chat,
 *   - starts matches (seed, stage) when both Active Ring fighters are ready,
 *   - relays WebRTC signaling between the two fighters (and game packets
 *     when P2P fails: the "relay" fallback transport),
 *   - fans the fighters' confirmed inputs out to spectators,
 *   - reconciles both fighters' results (winner + final checksum) and applies
 *     the room's rotation rule.
 *
 * The server never simulates a match: it only routes inputs and compares the
 * results the two deterministic peers report.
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
}

interface MatchReport {
  winnerSlot: number;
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
    };
    this.clients.set(c.id, c);
    return {
      message: (text) => this.onMessage(c, text),
      close: () => this.disconnect(c),
    };
  }

  private disconnect(c: Client): void {
    if (!this.clients.has(c.id)) return;
    this.leaveRoom(c, 'disconnect');
    this.clients.delete(c.id);
  }

  private send(c: Client, msg: ServerMessage): void {
    try {
      c.sock.send(JSON.stringify(msg));
    } catch {
      /* socket already gone; close handler cleans up */
    }
  }

  private error(c: Client, code: ErrorCode, message: string): void {
    this.send(c, { t: 'error', code, message });
  }

  private onMessage(c: Client, text: string): void {
    c.lastSeen = this.opts.now();
    if (text.length > MAX_MESSAGE_BYTES) return this.error(c, 'bad_request', 'message too large');
    let msg: ClientMessage;
    try {
      msg = JSON.parse(text) as ClientMessage;
    } catch {
      return this.error(c, 'bad_request', 'invalid JSON');
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return this.error(c, 'bad_request', 'missing type');
    if (msg.t !== 'hello' && !c.compat) return this.error(c, 'protocol', 'say hello first');
    try {
      this.handle(c, msg);
    } catch (e) {
      this.opts.log(`[server] ${c.id} ${msg.t}: ${(e as Error).message}`);
      this.error(c, 'bad_request', 'malformed message');
    }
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
        this.send(c, { t: 'welcome', id: c.id, serverName: this.name, protocol: PROTOCOL_VERSION });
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
        const other = this.opponent(c, msg.matchId);
        if (other) this.send(other, { t: msg.t, matchId: msg.matchId, data: msg.data });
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
        if (slot < 0 || m.reports.has(slot)) return;
        const reasons: MatchEndReason[] = ['ko', 'forfeit', 'disconnect', 'desync', 'timeout'];
        const reason = reasons.includes(msg.reason) ? msg.reason : 'ko';
        // You can only concede for yourself, or claim the win when the opponent vanished.
        const winnerSlot = reason === 'forfeit' ? 1 - slot : reason === 'disconnect' ? slot : Number.isInteger(msg.winnerSlot) ? msg.winnerSlot : -1;
        m.reports.set(slot, {
          winnerSlot,
          checksum: String(msg.checksum ?? '').slice(0, 16),
          frame: msg.frame | 0,
          reason,
        });
        if (m.firstReportAt === null) m.firstReportAt = this.opts.now();
        if (m.reports.size >= m.info.fighters.length || msg.reason === 'forfeit') this.resolve(e);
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
    // 1v1 rings for now; 3-4 fighter rings need the multi-peer rollback mesh.
    s.ringSize = 2;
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
    if (m && m.info.fighters.includes(c.id)) {
      const other = m.info.fighters.find((id) => id !== c.id) ?? null;
      // Leaving mid-match hands the win to the opponent.
      this.endMatch(e, m.info.phase === 'running' ? other : null, m.info.phase === 'running' ? (why === 'disconnect' ? 'disconnect' : 'forfeit') : 'aborted', c.id);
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
        };
      }),
      active: [...e.room.active],
      queue: [...e.room.queue],
      match: e.match ? { ...e.match.info } : null,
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
      phase: 'connecting',
    };
    e.match = { info, createdAt: this.opts.now(), peersReady: new Set(), reports: new Map(), firstReportAt: null, log: [] };
    this.opts.log(`[server] room ${s.code} match ${info.matchId}: ${info.names.join(' vs ')} on ${stage}`);
    for (const m of e.room.members) {
      const c = this.clients.get(m.id);
      if (c) this.send(c, { t: 'matchStart', match: info, slot: fighters.indexOf(m.id), spectatorDelay: s.spectatorDelayFrames });
    }
    this.broadcast(e);
  }

  private opponent(c: Client, matchId: number): Client | null {
    const m = c.room?.match;
    if (!m || m.info.matchId !== matchId || !m.info.fighters.includes(c.id)) return null;
    const id = m.info.fighters.find((f) => f !== c.id);
    return id ? this.clients.get(id) ?? null : null;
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
    if (!reps.length) return this.endMatch(e, null, 'timeout');
    const slotWinner = (r: MatchReport) => (r.winnerSlot >= 0 ? m.info.fighters[r.winnerSlot] ?? null : null);
    // A fighter conceding ends the match at once.
    const forfeit = reps.find((r) => r.reason === 'forfeit');
    if (forfeit) return this.endMatch(e, slotWinner(forfeit), 'forfeit');
    if (reps.some((r) => r.reason === 'desync')) return this.endMatch(e, null, 'desync');
    const kos = reps.filter((r) => r.reason === 'ko');
    if (kos.length === 2) {
      const [a, b] = kos as [MatchReport, MatchReport];
      // Both peers simulated the same match: same winner AND same final state.
      if (a.checksum !== b.checksum || a.winnerSlot !== b.winnerSlot) return this.endMatch(e, null, 'desync');
      return this.endMatch(e, slotWinner(a), 'ko');
    }
    if (kos.length === 1) return this.endMatch(e, slotWinner(kos[0]!), 'ko');
    // Only "opponent went silent" claims. Both claiming = they lost each
    // other (no contest); one claim stands only if the accused is really gone.
    if (reps.length > 1) return this.endMatch(e, null, 'aborted');
    const claimant = slotWinner(reps[0]!);
    const accused = m.info.fighters.find((id) => id !== claimant);
    const ac = accused ? this.clients.get(accused) : undefined;
    if (ac && this.opts.now() - ac.lastSeen < 5000) return this.endMatch(e, null, 'aborted');
    this.endMatch(e, claimant, 'disconnect');
  }

  private endMatch(e: RoomEntry, winner: string | null, reason: MatchEndReason, leaver?: string): void {
    const m = e.match;
    if (!m) return;
    e.match = null;
    if (reason === 'desync' || reason === 'aborted') e.room.abortMatch();
    else e.room.finishMatch(winner ? [winner] : []);
    e.history.push({
      matchId: m.info.matchId,
      names: m.info.names,
      characters: m.info.characters,
      winner: winner ? m.info.names[m.info.fighters.indexOf(winner)] ?? null : null,
      reason,
    });
    if (e.history.length > 20) e.history.shift();
    const msg: ServerMessage = { t: 'matchEnd', matchId: m.info.matchId, winner, reason };
    for (const mem of e.room.members) {
      if (mem.id === leaver) continue;
      const c = this.clients.get(mem.id);
      if (c) this.send(c, msg);
    }
    this.opts.log(`[server] room ${e.room.settings.code} match ${m.info.matchId} ended: ${reason}${winner ? ` (${winner})` : ''}`);
    if (leaver === undefined) {
      this.broadcast(e);
      this.maybeStart(e);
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
        this.endMatch(e, null, 'aborted');
      } else if (m.firstReportAt !== null && now - m.firstReportAt > this.opts.resultTimeoutMs) {
        this.resolve(e);
      }
    }
    for (const c of [...this.clients.values()]) {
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
