/**
 * Room lobby ("Battle Arena") + online match orchestration.
 *
 *   ┌ ACTIVE RING ───────────────┐ ┌ STANDS ─────┐
 *   │ [P1 card]   VS  [P2 card]  │ │ spectators  │
 *   └────────────────────────────┘ ├ CHAT ───────┤
 *   ┌ WAITING LINE ┐ ┌ actions ──┐ │             │
 *   └──────────────┘ └───────────┘ └─────────────┘
 *
 * When the server starts a match this scene builds the driver and pushes a
 * MatchScene: an OnlineDriver for each fighter (rollback over WebRTC or the
 * relay; a full mesh for 3-4 fighters), a SpectatorDriver for everyone else
 * (delayed confirmed input stream). Results are reported to the server,
 * which applies the rotation. A fighter that reconnects mid-match resumes
 * from the server's input log.
 */
import type { MatchEndReason, PublicMember } from '../../../shared/net-protocol';
import type { TrackId } from '../../engine/audio/audioManager';
import type { MatchRequest } from '../../engine/modes/gameModeController';
import { RULE_LABELS } from '../../engine/modes/gameModeController';
import { createMatchContext } from '../../engine/modes/matchFactory';
import { OnlineDriver, SpectatorDriver } from '../../engine/modes/onlineDrivers';
import type { OnlineMatch } from '../../engine/net/onlineService';
import type { ReplayMeta } from '../../engine/net/replay';
import { drawText, wrapText } from '../../engine/render/font';
import { VH, VW } from '../../engine/render/screen';
import type { App, Scene } from '../app';
import { backdrop, hint, MenuList, panel, UI, type MenuItem } from '../ui/widgets';
import { CharacterSelectScene } from './characterSelect';
import { MatchScene, saveReplay } from './matchScene';
import { MenuScene } from './menuScene';
import { openRoomSettings, ROTATION_NAMES } from './online';
import { ResultsScene } from './storyScenes';
import { TextInputScene } from './textInput';

const REASON_TEXT: Record<MatchEndReason, string> = {
  ko: 'K.O.',
  forfeit: 'forfeit',
  disconnect: 'disconnect',
  desync: 'desync (no contest)',
  aborted: 'cancelled',
  timeout: 'no result',
};

export class RoomScene implements Scene {
  music: TrackId = 'select';
  private readonly list: MenuList;
  /** Matches this scene already launched (or chose not to watch). */
  private readonly handled = new Set<number>();
  private seen = -1;

  constructor(private readonly app: App) {
    this.list = new MenuList(this.items(), 126, 120, 106, 6, app.menuSounds, 11);
  }

  private get on() {
    return this.app.online;
  }

  private items(): MenuItem[] {
    const on = this.on;
    const me = () => on.me();
    const fighting = () => !!on.room?.match && !!me() && on.room!.match!.fighters.includes(me()!.id);
    const items: MenuItem[] = [
      { label: 'Fighter', value: () => this.charName(me()?.character ?? null), disabled: fighting, onConfirm: () => this.chooseFighter() },
      {
        label: 'Ready',
        value: () => (me()?.ready ? 'YES' : 'NO'),
        color: UI.accent,
        disabled: () => fighting() || !me()?.character || !me()?.wantsToPlay,
        onConfirm: () => on.setReady(!me()?.ready),
        onLeft: () => on.setReady(!me()?.ready),
        onRight: () => on.setReady(!me()?.ready),
      },
      { label: 'Play', value: () => (me()?.wantsToPlay ? 'IN LINE' : 'WATCHING'), disabled: fighting, onConfirm: () => on.setWantsToPlay(!me()?.wantsToPlay), onLeft: () => on.setWantsToPlay(!me()?.wantsToPlay), onRight: () => on.setWantsToPlay(!me()?.wantsToPlay) },
      { label: 'Chat', onConfirm: () => this.chat() },
      {
        label: 'Watch Match',
        disabled: () => !on.match || on.match.slot >= 0 || !this.handled.has(on.match.info.matchId),
        onConfirm: () => {
          const m = on.match;
          if (m) this.launch(m);
        },
      },
      { label: 'Room Settings', disabled: () => !on.isHost() || !!on.room?.match, onConfirm: () => this.roomSettings() },
      { label: 'Kick Player', disabled: () => !on.isHost() || (on.room?.members.length ?? 0) < 2, onConfirm: () => this.kickMenu() },
      { label: 'Leave Room', color: UI.bad, onConfirm: () => this.leave() },
    ];
    return items;
  }

  private charName(id: string | null): string {
    if (!id) return '-';
    return (this.app.svc.registry.characters.get(id)?.name ?? id).toUpperCase().slice(0, 8);
  }

  // ---------------------------------------------------------------- actions

  private chooseFighter(): void {
    const css = new CharacterSelectScene(this.app, {
      slots: 1,
      controllers: [0],
      simultaneous: false,
      slotLabels: ['YOU'],
      modeLabel: `ONLINE: ${this.on.room?.settings.name ?? ''}`.toUpperCase(),
      onDone: (pick) => {
        this.on.select(pick.characters[0]!, pick.palettes[0]!);
        if (this.app.contains(css)) this.app.popTo((s) => s === css);
        this.app.pop();
      },
      onCancel: () => this.app.pop(),
    });
    this.app.push(css);
  }

  private chat(): void {
    this.app.push(new TextInputScene(this.app, { title: 'SAY', maxLength: 80, onDone: (v) => v && this.on.say(v) }));
  }

  private roomSettings(): void {
    const r = this.on.room;
    if (!r) return;
    const { hasPassword: _hp, code: _c, ...rest } = r.settings;
    openRoomSettings(this.app, this, { ...rest, password: null });
  }

  private kickMenu(): void {
    const on = this.on;
    const items: MenuItem[] = (on.room?.members ?? [])
      .filter((m) => m.id !== on.myId)
      .map((m) => ({
        label: m.name,
        onConfirm: () => {
          on.kick(m.id);
          this.app.pop();
        },
      }));
    this.app.push(new MenuScene(this.app, { title: 'KICK WHO?', items, overlay: true, width: 160 }));
  }

  private leave(): void {
    this.on.leaveRoom();
    this.app.pop();
  }

  onKey(code: string): boolean {
    if (code === 'KeyT') {
      this.chat();
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- update

  resume(): void {
    this.list.setItems(this.items());
  }

  /** A fight starting while we are in a sub-menu pulls us back to the room. */
  background(): void {
    const m = this.on.match;
    if (m && m.slot >= 0 && !m.claimed && !this.handled.has(m.info.matchId)) this.backToRoom();
  }

  update(): void {
    const on = this.on;
    if (!on.room) {
      this.app.pop();
      return;
    }
    if (this.seen !== on.version) {
      this.seen = on.version;
      this.list.setItems(this.items());
    }
    const m = on.match;
    if (m && !this.handled.has(m.info.matchId)) {
      this.handled.add(m.info.matchId);
      this.launch(m);
      return;
    }
    for (const { action } of this.app.actions) {
      if (this.list.handle(action)) continue;
      if (action === 'back') {
        this.app.sfx('ui_back');
        this.leave();
        return;
      }
    }
    this.list.pointer(this.app.input.pointer);
  }

  // --------------------------------------------------------- online match

  private launch(m: OnlineMatch): void {
    const app = this.app;
    const svc = app.svc;
    const info = m.info;
    const setup = {
      characters: info.characters,
      palettes: info.palettes,
      stage: info.stage,
      seed: info.seed,
      roundsToWin: info.roundsToWin,
      roundSeconds: info.roundSeconds,
      competitive: info.competitive,
      rules: info.rules,
      teams: info.teams,
      // Online, everyone controls their own pony (tag partners take turns).
      controls: info.fighters.map((_, i) => i),
    };
    let ctx;
    try {
      ctx = createMatchContext(svc.registry, svc.hooks, setup);
    } catch (e) {
      app.toast({ kind: 'error', title: 'Cannot load match', detail: (e as Error).message.slice(0, 48) });
      if (m.slot >= 0) this.on.reportResult(-1, '', 0, 'forfeit');
      return;
    }
    const label = (info.fighters.length === 2 ? `${info.names[0]} VS ${info.names[1]}` : `${RULE_LABELS[info.rules]}: ${info.names.join(', ')}`).toUpperCase().slice(0, 60);
    const meta: ReplayMeta = { mode: 'online', characters: setup.characters, palettes: setup.palettes, stage: setup.stage, config: ctx.config, simAddons: svc.hooks.simFingerprint() };
    const request: MatchRequest = { mode: m.slot >= 0 ? 'online' : 'spectate', setup, sources: info.fighters.map(() => ({ kind: 'local', device: 0 })), label };
    m.claimed = true;
    if (m.slot >= 0) this.launchFighter(m, ctx, request, meta);
    else this.launchSpectator(m, ctx, request, meta);
  }

  private backToRoom(): void {
    if (this.app.contains(this)) this.app.popTo((s) => s === this);
  }

  private launchFighter(m: OnlineMatch, ctx: ReturnType<typeof createMatchContext>, request: MatchRequest, meta: ReplayMeta): void {
    const app = this.app;
    const on = this.on;
    const svc = app.svc;
    const delay = svc.settings.settings.input.inputDelay;
    const d = new OnlineDriver(ctx, m.slot, m.transport!, delay, request.label, meta, svc.engineVersion, () => m.go, (start, inputs) => on.uploadSpec(start, inputs), m.resume);
    on.attach(m, d.hooks());
    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      const st = d.session.stats;
      on.reportLinkStats({ kind: on.linkKind(m), pingMs: st.pingMs, avgRollback: st.avgRollback, maxRollback: st.maxRollbackFrames, stalls: st.stalls + st.syncWaits });
      on.linger(() => d.pump(), () => d.close());
      if (on.match === m) on.clearMatch();
    };
    const others = m.info.names.filter((_, i) => i !== m.slot);
    const opponent = others.length === 1 ? others[0]! : `${others.length} rivals`;
    const nameOf = (slot: number) => (m.info.names[slot] ?? '?').toUpperCase();
    const scene = new MatchScene(
      app,
      request,
      {
        onFinished: (_driver, stats, replayName) => {
          on.reportResult(d.winnerTeam(), d.finalChecksum(), d.world.frame, 'ko');
          cleanup();
          const won = d.won();
          const draw = d.winnerTeam() < 0;
          const outcome = stats.outcomeFor(d.world, m.slot);
          const reward = svc.economy.awardMatch({ ...outcome.summary, mode: 'online', won, vsCpu: false, playerCharacter: request.setup.characters[m.slot] ?? null });
          const st = d.session.stats;
          app.replace(
            new ResultsScene(app, {
              title: draw ? 'DRAW' : won ? 'VICTORY' : 'DEFEAT',
              won,
              lines: reward.lines,
              total: reward.total,
              extra: [`vs ${opponent}`, `${on.linkKind(m).toUpperCase()} ping ${st.pingMs}ms  rollback avg ${st.avgRollback}f max ${st.maxRollbackFrames}f`],
              replayName,
              items: [{ label: 'Back to Room', onConfirm: () => this.backToRoom() }],
            }),
          );
        },
        onQuit: () => {
          cleanup();
          this.backToRoom();
        },
      },
      undefined,
      {
        driver: d,
        online: {
          spectating: false,
          beforeTick: () => {},
          abort: () => {
            const end = m.end;
            if (end && end.reason !== 'ko') {
              const iWon = end.winners.includes(on.myId);
              if (iWon) {
                // Quitting in the first 20 s pays nothing (no free wins from a friend's instant forfeit).
                if (d.world.frame < 1200) return { title: `${opponent} left: you win!`, good: true };
                const r = svc.economy.awardMatch({ mode: 'online', won: true, vsCpu: false, playerCharacter: request.setup.characters[m.slot] ?? null, perfectRounds: 0, maxCombo: 0, finishedWithAwakening: false, awakenings: 0, transitions: 0 });
                return { title: `${opponent} left: you win!`, detail: `+${r.total} ${svc.economy.currencyName}`, good: true };
              }
              return { title: 'Match ended', detail: REASON_TEXT[end.reason] };
            }
            if (m.linkState === 'failed') return { title: 'Could not connect to opponent', detail: 'Try enabling Relay Fallback' };
            if (d.desynced()) {
              on.reportResult(-1, d.finalChecksum(), d.world.frame, 'desync');
              return { title: 'Desync detected', detail: 'Match cancelled (no contest)' };
            }
            if (!on.room && !on.reconnecting) return { title: 'Disconnected from server', detail: 'The match could not continue' };
            // Dropped server connections are the server's call (grace period); this
            // only catches peers the server still sees but we cannot reach.
            if (d.started && d.disconnected() && !m.away.size && !on.reconnecting) {
              on.reportResult(d.world.fighters[m.slot]?.team ?? m.slot, d.finalChecksum(), d.world.frame, 'disconnect');
              return { title: 'Opponent connection lost', detail: 'Result sent to the server' };
            }
            if (!d.started && performance.now() - m.createdAt > 25000) return { title: 'Connection timed out' };
            return null;
          },
          leave: () => {
            on.reportResult(-1, d.finalChecksum(), d.world.frame, 'forfeit');
            app.toast({ kind: 'info', title: 'You forfeited' });
            cleanup();
            this.backToRoom();
          },
          hud: () => {
            const st = d.session.stats;
            return [
              `${on.linkKind(m).toUpperCase()}${m.links.size > 1 ? ` MESH x${m.links.size}` : ''}  PING ${st.pingMs}MS  DELAY ${delay}F`,
              `ROLLBACK ${st.lastRollbackFrames}F (MAX ${st.maxRollbackFrames})  ADV ${st.frameAdvantage}`,
            ];
          },
          banner: () => {
            if (on.reconnecting) return `CONNECTION LOST - RECONNECTING... ${Math.floor((performance.now() - on.reconnecting.since) / 1000)}S`;
            if (!d.started) return m.linkState === 'connecting' ? (m.links.size > 1 ? 'CONNECTING TO FIGHTERS...' : 'CONNECTING TO OPPONENT...') : 'WAITING FOR OPPONENT...';
            const away = [...m.away];
            if (away.length && !d.finished()) {
              const [slot, a] = away[0]!;
              const left = Math.max(0, Math.ceil((a.graceMs - (performance.now() - a.since)) / 1000));
              return `${nameOf(slot)} LOST CONNECTION - WAITING ${left}S`;
            }
            const silent = d.silentPeers();
            if (d.waiting() && silent.length && !d.finished()) return `WAITING FOR ${nameOf(silent[0]!)}... ${Math.floor(d.session.stats.silentMs / 1000)}S`;
            return null;
          },
        },
      },
    );
    app.push(scene);
  }

  private launchSpectator(m: OnlineMatch, ctx: ReturnType<typeof createMatchContext>, request: MatchRequest, meta: ReplayMeta): void {
    const app = this.app;
    const on = this.on;
    const keep = app.svc.settings.settings.online.saveSpectatorReplays;
    const d = new SpectatorDriver(ctx, m.spectatorDelay, request.label, keep ? meta : null, app.svc.engineVersion);
    let saved = false;
    const done = () => {
      if (on.match === m) on.clearMatch();
      // Cancelled, forfeited or left early: keep what was watched.
      const partial = !saved && !d.finished() ? d.partialReplay() : null;
      if (partial) {
        saved = true;
        void saveReplay(app, partial, meta.characters, '_partial').then((n) => n && app.toast({ kind: 'info', title: 'Partial replay saved', detail: n }));
      }
      this.backToRoom();
    };
    const scene = new MatchScene(
      app,
      request,
      {
        onFinished: (_driver, _stats, replayName) => {
          saved = replayName !== null;
          const w = d.world;
          const winners = w.fighters.filter((f) => f.team === w.matchWinner).map((f) => m.info.names[f.slot]);
          app.toast({ kind: 'info', title: winners.length ? `${winners.join(' & ')} ${winners.length > 1 ? 'win' : 'wins'}!` : 'Draw!', detail: request.label });
          done();
        },
        onQuit: done,
      },
      undefined,
      {
        driver: d,
        saveReplay: keep,
        online: {
          spectating: true,
          beforeTick: () => {
            for (const q of m.specQueue.splice(0)) d.feed(q.start, q.inputs);
            if (m.end) d.ended = true;
          },
          abort: () => (m.end && d.exhausted() && !d.finished() ? { title: 'Match ended', detail: REASON_TEXT[m.end.reason] } : null),
          leave: done,
          hud: () => [`SPECTATING  ${request.label}`, `BUFFER ${(Math.max(0, d.buffered) / 60).toFixed(1)}S  DELAY ${(d.delayFrames / 60).toFixed(1)}S`],
          banner: () => (d.world.frame === 0 && d.received < d.delayFrames ? 'BUFFERING MATCH...' : null),
        },
      },
    );
    app.push(scene);
  }

  // ------------------------------------------------------------------ draw

  draw(g: CanvasRenderingContext2D): void {
    const on = this.on;
    const r = on.room;
    backdrop(g, this.app.time, '#14306a');
    if (!r) return;
    const s = r.settings;
    const reg = this.app.svc.registry;
    const byId = new Map(r.members.map((m) => [m.id, m]));
    // Header
    drawText(g, s.name.toUpperCase(), 8, 5, { color: UI.accent });
    drawText(g, `CODE ${r.code}`, VW - 8, 5, { color: '#ffe066', align: 'right' });
    const stage = s.stage === 'random' ? 'RANDOM STAGE' : reg.stages.get(s.stage)?.name.toUpperCase() ?? s.stage;
    drawText(g, `${ROTATION_NAMES[s.rotation]}${s.winCap ? ` (CAP ${s.winCap})` : ''}  FT${s.roundsToWin}  ${stage}  ${r.members.length}/${s.maxPlayers}${s.hasPassword ? '  PW' : ''}${s.visibility === 'private' ? '  PRIVATE' : ''}`, 8, 15, { color: UI.dim });

    // Active ring
    panel(g, 6, 25, 232, 90);
    drawText(g, 'ACTIVE RING', 12, 28, { color: UI.info });
    const ring = r.active.map((id) => byId.get(id) ?? null);
    if (s.ringSize <= 2) {
      for (let i = 0; i < 2; i++) this.drawCard(g, 10 + i * 116, 38, ring[i] ?? null, i, r.hostId);
      drawText(g, 'VS', 122, 70, { color: UI.accent, align: 'center', scale: 1 });
    } else {
      const rules = s.ringSize === 4 && s.ringRules !== 'ffa' ? s.ringRules : 'ffa';
      drawText(g, `${RULE_LABELS[rules]} (${s.ringSize})`, 232, 28, { color: UI.accent, align: 'right' });
      for (let i = 0; i < s.ringSize; i++) this.drawMiniCard(g, 10 + (i % 2) * 116, 38 + Math.floor(i / 2) * 31, ring[i] ?? null, i, r.hostId, rules === 'ffa' ? i : i < 2 ? 0 : 1);
    }
    if (r.match) {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(8, 100, 228, 12);
      const watching = on.match && on.match.slot < 0;
      drawText(g, r.match.phase === 'connecting' ? 'CONNECTING FIGHTERS...' : watching ? 'FIGHTING!  (WATCH MATCH)' : 'FIGHTING!', 122, 102, { color: UI.accent, align: 'center' });
    }

    // Waiting line
    panel(g, 6, 118, 116, 72);
    drawText(g, 'WAITING LINE', 12, 121, { color: UI.info });
    r.queue.slice(0, 6).forEach((id, i) => {
      const m = byId.get(id);
      if (!m) return;
      drawText(g, `${i + 1}.${m.name}`.toUpperCase().slice(0, 12), 12, 131 + i * 9, { color: m.id === on.myId ? UI.accent : UI.text });
      drawText(g, m.ready ? '✓' : '', 114, 131 + i * 9, { color: UI.good, align: 'right' });
    });
    if (!r.queue.length) drawText(g, 'EMPTY', 12, 131, { color: UI.dim });

    // Actions
    panel(g, 124, 118, 114, 72);
    this.list.draw(g, this.app.time);

    // Stands
    const stands = r.members.filter((m) => m.role === 'spectator');
    panel(g, 242, 25, 136, 42);
    drawText(g, `STANDS (${stands.length})`, 248, 28, { color: UI.info });
    stands.slice(0, 3).forEach((m, i) => drawText(g, m.name.toUpperCase().slice(0, 16), 248, 38 + i * 8, { color: m.id === on.myId ? UI.accent : UI.text }));
    if (stands.length > 3) drawText(g, `+${stands.length - 3}`, 372, 54, { color: UI.dim, align: 'right' });

    // Chat
    panel(g, 242, 70, 136, 120);
    drawText(g, 'CHAT (T)', 248, 73, { color: UI.info });
    const lines: Array<{ text: string; color: string }> = [];
    for (const c of on.chat) {
      const text = c.system ? c.text : `${c.name}: ${c.text}`;
      for (const ln of wrapText(text, 126)) lines.push({ text: ln, color: c.system ? UI.dim : c.name === this.app.svc.settings.settings.online.playerName ? UI.accent : UI.text });
    }
    lines.slice(-12).forEach((l, i) => drawText(g, l.text, 248, 83 + i * 9, { color: l.color, shadow: null }));

    // Footer: last result + my link
    const last = r.history[r.history.length - 1];
    const meM = on.me();
    const foot = last
      ? `LAST: ${last.names.join(' VS ')} - ${last.winner ? `${last.winner} WINS` : 'NO WINNER'} (${REASON_TEXT[last.reason]})`
      : meM?.link
        ? `YOUR LINK: ${meM.link.kind.toUpperCase()} ${meM.link.pingMs}MS RB ${meM.link.avgRollback}F`
        : `SERVER PING ${meM?.pingMs ?? 0}MS`;
    drawText(g, foot.toUpperCase().slice(0, 62), 8, 194, { color: UI.dim });
    const help = this.list.helpText();
    hint(g, help ?? `Enter select  T chat  Esc leave   ${on.isHost() ? 'You are the host' : ''}`);
    void VH;
  }

  /** Compact fighter card for 3-4 fighter rings. */
  private drawMiniCard(g: CanvasRenderingContext2D, x: number, y: number, m: PublicMember | null, slot: number, hostId: string, team: number): void {
    const w = 108;
    const tint = ['rgba(255,90,90,0.14)', 'rgba(74,176,255,0.14)', 'rgba(126,224,106,0.14)', 'rgba(255,204,51,0.14)'];
    g.fillStyle = tint[team % 4]!;
    g.fillRect(x, y, w, 28);
    if (!m) {
      drawText(g, `P${slot + 1}: WAITING...`, x + 3, y + 10, { color: UI.dim });
      return;
    }
    const on = this.on;
    const c = m.character ? this.app.svc.registry.characters.get(m.character) : null;
    if (c) this.app.sprites.drawAt(g, c, 'idle0', { kind: 'palette', id: m.palette ?? c.palettes[0]!.id }, x + 12, y + 27, 0.75, { sheetScale: 0.5, flip: slot % 2 === 1 });
    drawText(g, `${m.id === hostId ? '★' : ''}${m.name}`.toUpperCase().slice(0, 13), x + 26, y + 2, { color: m.id === on.myId ? UI.accent : UI.text });
    drawText(g, this.charName(m.character).slice(0, 13), x + 26, y + 11, { color: UI.dim });
    drawText(g, m.away ? 'AWAY' : m.ready ? 'READY' : '...', x + 26, y + 20, { color: m.away ? UI.bad : m.ready ? UI.good : UI.dim });
    drawText(g, `${m.link?.pingMs ?? m.pingMs}MS`, x + w - 3, y + 20, { color: UI.dim, align: 'right' });
  }

  private drawCard(g: CanvasRenderingContext2D, x: number, y: number, m: PublicMember | null, slot: number, hostId: string): void {
    const w = 108;
    g.fillStyle = slot === 0 ? 'rgba(255,90,90,0.12)' : 'rgba(74,176,255,0.12)';
    g.fillRect(x, y, w, 60);
    if (!m) {
      drawText(g, 'WAITING FOR', x + w / 2, y + 20, { color: UI.dim, align: 'center' });
      drawText(g, 'CHALLENGER', x + w / 2, y + 30, { color: UI.dim, align: 'center' });
      return;
    }
    const on = this.on;
    const name = `${m.id === hostId ? '★' : ''}${m.name}`.toUpperCase().slice(0, 14);
    drawText(g, name, x + 3, y + 2, { color: m.id === on.myId ? UI.accent : slot === 0 ? '#ff8a8a' : '#8ac8ff' });
    const c = m.character ? this.app.svc.registry.characters.get(m.character) : null;
    if (c) {
      const frame = Math.floor(this.app.time * 3) % 2 ? 'idle1' : 'idle0';
      this.app.sprites.drawAt(g, c, frame, { kind: 'palette', id: m.palette ?? c.palettes[0]!.id }, x + 28, y + 57, 1.5, { sheetScale: 1, flip: slot === 1 });
    }
    const tx = x + 56;
    drawText(g, this.charName(m.character), tx, y + 14, { color: UI.text });
    drawText(g, m.away ? 'AWAY' : m.ready ? 'READY' : 'NOT READY', tx, y + 24, { color: m.away ? UI.bad : m.ready ? UI.good : UI.dim });
    drawText(g, `W${m.wins} STK${m.streak}`, tx, y + 34, { color: UI.dim });
    // Ping bars (server round trip; link quality after a match)
    const ping = m.link?.pingMs ?? m.pingMs;
    const bars = ping < 60 ? 4 : ping < 120 ? 3 : ping < 200 ? 2 : 1;
    for (let b = 0; b < 4; b++) {
      g.fillStyle = b < bars ? (bars >= 3 ? UI.good : bars === 2 ? '#ffe066' : UI.bad) : '#2a2440';
      g.fillRect(tx + b * 4, y + 52 - (b + 1) * 2, 3, (b + 1) * 2);
    }
    drawText(g, `${ping}MS`, tx + 18, y + 45, { color: UI.dim });
  }
}
