/**
 * 8-player "Battle Arena" room model (authoritative, transport-agnostic).
 * The lobby server (server/lobbyServer.ts) runs one BattleRoom per room; the
 * same code could run on a player-hosted server for LAN play.
 *
 * Slot states:
 *   - Active Ring: players currently fighting (2, or 3-4 for FFA / Teams / Tag)
 *   - Waiting Line: ordered queue, rotated by the room's rule
 *   - Spectator Stands: watch only; never part of the rollback input exchange
 *
 * Bandwidth plan: only Active Ring members exchange per-frame rollback
 * inputs P2P. Spectators get the host's confirmed input stream delayed by a
 * few frames (or periodic snapshots), so 8 players never affect match ping.
 */

export type RotationRule = 'winnerStays' | 'loserStays' | 'fullRotation' | 'random';
export type SlotRole = 'active' | 'queue' | 'spectator';
export type SpectatorCamera = 'follow' | 'auto' | 'free';

export interface RoomMember {
  id: string;
  name: string;
  role: SlotRole;
  character: string | null;
  palette: string | null;
  ready: boolean;
  /** Wants to fight (joins the queue) vs pure spectator. */
  wantsToPlay: boolean;
  wins: number;
  streak: number;
  pingMs: number;
}

export interface RoomSettings {
  code: string;
  name: string;
  password: string | null;
  /** public: listed in the room browser; private: join by code only. */
  visibility: 'public' | 'private';
  maxPlayers: number;
  ringSize: 2 | 3 | 4;
  /** Rules for rings of 3-4 (teams/tag need exactly 4 fighters, else FFA). */
  ringRules: 'ffa' | 'teams' | 'tag';
  rotation: RotationRule;
  /** Stage id, or "random" (picked per match from the host's stage pool). */
  stage: string;
  roundsToWin: number;
  /** 0 = no timer. */
  roundSeconds: number;
  competitive: boolean;
  /** Max consecutive wins before a "winner stays" champion rotates out (0 = no cap). */
  winCap: number;
  spectatorDelayFrames: number;
}

export type RoomEvent =
  | { type: 'joined'; member: RoomMember }
  | { type: 'left'; id: string }
  | { type: 'roles'; active: string[]; queue: string[] }
  | { type: 'select'; id: string; character: string | null; palette: string | null }
  | { type: 'matchStart'; fighters: string[]; stage: string }
  | { type: 'matchEnd'; winners: string[] };

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(rand: () => number): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}

export class BattleRoom {
  readonly members: RoomMember[] = [];
  /** Ordered ids. */
  active: string[] = [];
  queue: string[] = [];
  matchInProgress = false;
  readonly log: RoomEvent[] = [];

  constructor(public settings: RoomSettings, public hostId: string, private readonly rand: () => number = Math.random) {}

  private emit(e: RoomEvent): void {
    this.log.push(e);
    if (this.log.length > 200) this.log.shift();
  }

  get(id: string): RoomMember | undefined {
    return this.members.find((m) => m.id === id);
  }

  join(id: string, name: string, password: string | null, wantsToPlay = true): { ok: boolean; reason?: string } {
    if (this.get(id)) return { ok: false, reason: 'already in room' };
    if (this.members.length >= this.settings.maxPlayers) return { ok: false, reason: 'room full' };
    if (this.settings.password && this.settings.password !== password) return { ok: false, reason: 'wrong password' };
    const m: RoomMember = { id, name, role: 'spectator', character: null, palette: null, ready: false, wantsToPlay, wins: 0, streak: 0, pingMs: 0 };
    this.members.push(m);
    if (wantsToPlay) this.queue.push(id);
    this.emit({ type: 'joined', member: m });
    if (!this.matchInProgress) this.fillRing();
    this.syncRoles();
    return { ok: true };
  }

  leave(id: string): void {
    const i = this.members.findIndex((m) => m.id === id);
    if (i < 0) return;
    this.members.splice(i, 1);
    // The room keeps going: the longest-present member becomes the host.
    if (this.hostId === id && this.members.length) this.hostId = this.members[0]!.id;
    this.queue = this.queue.filter((q) => q !== id);
    const wasActive = this.active.includes(id);
    this.active = this.active.filter((a) => a !== id);
    if (wasActive && !this.matchInProgress) this.fillRing();
    this.syncRoles();
    this.emit({ type: 'left', id });
  }

  /** Toggle between the waiting line and the spectator stands. */
  setWantsToPlay(id: string, wants: boolean): void {
    const m = this.get(id);
    if (!m) return;
    m.wantsToPlay = wants;
    if (wants && !this.queue.includes(id) && !this.active.includes(id)) this.queue.push(id);
    if (!wants) this.queue = this.queue.filter((q) => q !== id);
    if (!this.matchInProgress) this.fillRing();
    this.syncRoles();
  }

  select(id: string, character: string | null, palette: string | null): void {
    const m = this.get(id);
    if (!m) return;
    m.character = character;
    m.palette = palette;
    m.ready = false;
    this.emit({ type: 'select', id, character, palette });
  }

  setReady(id: string, ready: boolean): void {
    const m = this.get(id);
    if (m) m.ready = ready && m.character !== null;
  }

  canStart(): boolean {
    return !this.matchInProgress && this.active.length >= 2 && this.active.every((id) => this.get(id)?.ready);
  }

  start(): string[] | null {
    if (!this.canStart()) return null;
    this.matchInProgress = true;
    this.emit({ type: 'matchStart', fighters: [...this.active], stage: this.settings.stage });
    return [...this.active];
  }

  /**
   * Cancel a match without a result (connection failure, desync): nobody
   * rotates and the fighters have to ready up again.
   */
  abortMatch(): void {
    if (!this.matchInProgress) return;
    this.matchInProgress = false;
    this.emit({ type: 'matchEnd', winners: [] });
    for (const id of this.active) {
      const m = this.get(id);
      if (m) m.ready = false;
    }
    this.fillRing();
    this.syncRoles();
  }

  /** Apply the rotation rule after a match. `winners` are active-ring ids. */
  finishMatch(winners: string[]): void {
    if (!this.matchInProgress) return;
    this.matchInProgress = false;
    this.emit({ type: 'matchEnd', winners });
    const losers = this.active.filter((id) => !winners.includes(id));
    for (const id of this.active) {
      const m = this.get(id);
      if (!m) continue;
      if (winners.includes(id)) {
        m.wins++;
        m.streak++;
      } else m.streak = 0;
      m.ready = false;
    }
    let stay: string[] = [];
    switch (this.settings.rotation) {
      case 'winnerStays':
        stay = winners.filter((id) => this.settings.winCap === 0 || (this.get(id)?.streak ?? 0) < this.settings.winCap);
        break;
      case 'loserStays':
        stay = losers;
        break;
      case 'fullRotation':
        stay = [];
        break;
      case 'random':
        stay = [];
        break;
    }
    const leaving = this.active.filter((id) => !stay.includes(id));
    for (const id of leaving) {
      // A winner rotating out (win cap / full rotation) starts a fresh streak next time.
      const m = this.get(id);
      if (m && winners.includes(id)) m.streak = 0;
    }
    this.active = stay;
    // Rotated-out players go to the back of the line (if they still want to play).
    for (const id of leaving) if (this.get(id)?.wantsToPlay) this.queue.push(id);
    if (this.settings.rotation === 'random') this.shuffleQueue();
    this.fillRing();
    this.syncRoles();
  }

  private shuffleQueue(): void {
    for (let i = this.queue.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [this.queue[i], this.queue[j]] = [this.queue[j]!, this.queue[i]!];
    }
  }

  private fillRing(): void {
    while (this.active.length < this.settings.ringSize && this.queue.length > 0) this.active.push(this.queue.shift()!);
  }

  private syncRoles(): void {
    for (const m of this.members) {
      m.role = this.active.includes(m.id) ? 'active' : this.queue.includes(m.id) ? 'queue' : 'spectator';
    }
    this.emit({ type: 'roles', active: [...this.active], queue: [...this.queue] });
  }

  /** Who must exchange per-frame rollback inputs (everyone else spectates). */
  rollbackPeers(): string[] {
    return [...this.active];
  }

  spectators(): string[] {
    return this.members.filter((m) => m.role !== 'active').map((m) => m.id);
  }
}
