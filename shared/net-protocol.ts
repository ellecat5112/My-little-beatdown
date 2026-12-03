/**
 * Wire protocol between game clients and the lobby / signaling server
 * (server/). JSON text frames over a WebSocket.
 *
 *  - Lobby: room browser, create/join, waiting line, character + ready.
 *  - Signaling: WebRTC offer/answer/ICE relayed between fighters (every
 *    pair of fighters in a 3-4 fighter ring has its own link: a full mesh).
 *  - Relay: fallback game transport through the server when P2P fails.
 *  - Spectating: fighters upload confirmed inputs; the server fans them out.
 *  - Reconnect: a fighter whose connection drops mid-match has a grace
 *    window to come back (resume token); the others wait. If it does not
 *    return, a 1v1 goes to the opponent and a bigger ring drops it (its
 *    pony stands idle) and plays on.
 *
 * Shared by the renderer (src/engine/net) and the Node server, so it must
 * only import types.
 */
import type { RoomSettings, RotationRule, SlotRole } from '../src/engine/net/lobby';
import type { MatchRules } from '../src/engine/sim/types';

export const PROTOCOL_VERSION = 2;
export const DEFAULT_SERVER_PORT = 7380;
export const MAX_NAME_LENGTH = 16;
export const MAX_CHAT_LENGTH = 80;
export const MAX_MESSAGE_BYTES = 64 * 1024;

/** Everything that must match for two clients to simulate the same match. */
export interface ClientCompat {
  engineVersion: string;
  /** Checksum of compiled characters, stages and matchups. */
  contentHash: string;
  /** Add-ons with sim.* hooks (HookRegistry.simFingerprint()). */
  simAddons: string;
}

export type LinkKind = 'rtc' | 'relay';

export interface LinkStats {
  kind: LinkKind;
  pingMs: number;
  avgRollback: number;
  maxRollback: number;
  stalls: number;
}

export interface PublicMember {
  id: string;
  name: string;
  role: SlotRole;
  character: string | null;
  palette: string | null;
  ready: boolean;
  wantsToPlay: boolean;
  wins: number;
  streak: number;
  /** Round-trip time to the lobby server. */
  pingMs: number;
  /** Peer link quality from the member's most recent match. */
  link: LinkStats | null;
  /** Connection lost mid-match; the server is holding the slot. */
  away: boolean;
}

export type PublicRoomSettings = Omit<RoomSettings, 'password'> & { hasPassword: boolean };

export interface MatchInfo {
  matchId: number;
  /** Member ids in slot order (slot 0 = P1). */
  fighters: string[];
  names: string[];
  characters: string[];
  palettes: string[];
  stage: string;
  seed: number;
  roundsToWin: number;
  roundSeconds: number;
  competitive: boolean;
  rules: MatchRules;
  /** Team per fighter slot. */
  teams: number[];
  phase: 'connecting' | 'running';
  /** Fighter slots that left for good (their pony stands idle). */
  dropped: number[];
}

export interface MatchRecord {
  matchId: number;
  names: string[];
  characters: string[];
  winner: string | null;
  reason: MatchEndReason;
}

export type MatchEndReason = 'ko' | 'forfeit' | 'disconnect' | 'desync' | 'aborted' | 'timeout';

export interface RoomState {
  code: string;
  hostId: string;
  settings: PublicRoomSettings;
  members: PublicMember[];
  active: string[];
  queue: string[];
  match: MatchInfo | null;
  history: MatchRecord[];
}

export interface RoomSummary {
  code: string;
  name: string;
  hostName: string;
  members: number;
  maxPlayers: number;
  rotation: RotationRule;
  stage: string;
  locked: boolean;
  inMatch: boolean;
  /** False when the room runs different content / add-ons than you. */
  compatible: boolean;
}

export type RoomSettingsInput = Partial<Omit<RoomSettings, 'code'>>;

// ----------------------------------------------------------------- client

export type ClientMessage =
  | { t: 'hello'; protocol: number; name: string; compat: ClientCompat; resume?: string }
  | { t: 'listRooms' }
  | { t: 'createRoom'; settings: RoomSettingsInput; stagePool: string[] }
  | { t: 'joinRoom'; code: string; password: string | null; spectate: boolean }
  | { t: 'leaveRoom' }
  | { t: 'updateRoom'; settings: RoomSettingsInput }
  | { t: 'setWantsToPlay'; wants: boolean }
  | { t: 'select'; character: string; palette: string }
  | { t: 'ready'; ready: boolean }
  | { t: 'chat'; text: string }
  | { t: 'kick'; id: string }
  /** `to`: the fighter slot this is for. */
  | { t: 'signal'; matchId: number; to: number; data: unknown }
  | { t: 'relay'; matchId: number; to: number; data: unknown }
  | { t: 'peerReady'; matchId: number; link: LinkKind }
  | { t: 'spec'; matchId: number; start: number; inputs: number[] }
  /** The inputs we hold for `slot` beyond `start - 1` (answering 'collect'). */
  | { t: 'known'; matchId: number; slot: number; start: number; inputs: number[] }
  /** winnerTeam: the team that won (-1 draw). */
  | { t: 'matchResult'; matchId: number; winnerTeam: number; checksum: string; frame: number; reason: MatchEndReason }
  | { t: 'linkStats'; stats: LinkStats }
  | { t: 'pong'; at: number };

// ----------------------------------------------------------------- server

export type ServerMessage =
  /** `resume`: secret token to reclaim this seat after a dropped connection. */
  | { t: 'welcome'; id: string; serverName: string; protocol: number; resume: string; resumed: boolean }
  | { t: 'error'; code: ErrorCode; message: string }
  | { t: 'rooms'; rooms: RoomSummary[] }
  | { t: 'room'; state: RoomState }
  | { t: 'left'; reason: string }
  | { t: 'chat'; from: string | null; name: string; text: string }
  | { t: 'matchStart'; match: MatchInfo; slot: number; spectatorDelay: number }
  | { t: 'matchGo'; matchId: number }
  /** `from`: the fighter slot that sent it. */
  | { t: 'signal'; matchId: number; from: number; data: unknown }
  | { t: 'relay'; matchId: number; from: number; data: unknown }
  | { t: 'spec'; matchId: number; start: number; inputs: number[] }
  /** A fighter's connection dropped (away) or came back; `graceMs` left to return. */
  | { t: 'peerAway'; matchId: number; slot: number; away: boolean; graceMs: number }
  /** Server asks the fighters for the inputs they hold for `slot` from `start`. */
  | { t: 'collect'; matchId: number; slot: number; start: number }
  /** `slot` left for good: these are its last inputs (from `start`), then neutral forever. */
  | { t: 'peerDropped'; matchId: number; slot: number; start: number; inputs: number[] }
  /**
   * Back in a running match after reconnecting: the confirmed input log
   * (flattened per frame from frame 1) and our own inputs the others hold
   * beyond it.
   */
  | { t: 'matchResume'; match: MatchInfo; slot: number; log: number[]; own: { start: number; inputs: number[] } }
  | { t: 'matchEnd'; matchId: number; winner: string | null; winners: string[]; reason: MatchEndReason }
  | { t: 'ping'; at: number };

export type ErrorCode =
  | 'protocol'
  | 'bad_request'
  | 'not_found'
  | 'full'
  | 'password'
  | 'incompatible'
  | 'not_host'
  | 'busy'
  | 'rate_limited'
  | 'server_full';

/** Names are drawn with the bitmap font: keep them to printable ASCII. */
export function sanitizeName(raw: unknown, fallback = 'Player'): string {
  const s = typeof raw === 'string' ? raw.replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH) : '';
  return s || fallback;
}

export function sanitizeChat(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/[^\x20-\x7e]/g, '').trim().slice(0, MAX_CHAT_LENGTH) : '';
}

export function sameCompat(a: ClientCompat, b: ClientCompat): boolean {
  return a.engineVersion === b.engineVersion && a.contentHash === b.contentHash && a.simAddons === b.simAddons;
}
