/**
 * Online menu, room browser and room settings editor.
 *
 *   ONLINE menu      name, server address, connect, LAN hosting (desktop),
 *                    relay fallback, ICE servers, net HUD
 *   Room browser     public rooms on the server (auto refresh), join / watch
 *   Room settings    create a room or (host) change it
 *
 * Entering a room (create / join / join by code) switches to RoomScene.
 */
import type { LanServerStatus } from '../../../shared/host-api';
import { DEFAULT_SERVER_PORT, MAX_NAME_LENGTH, type RoomSettingsInput } from '../../../shared/net-protocol';
import type { TrackId } from '../../engine/audio/audioManager';
import type { RotationRule } from '../../engine/net/lobby';
import { normalizeServerUrl } from '../../engine/net/signalingClient';
import { drawText, wrapText } from '../../engine/render/font';
import { VH, VW } from '../../engine/render/screen';
import type { App, Scene } from '../app';
import { backdrop, cycle, hint, MenuList, panel, title, UI, type MenuItem } from '../ui/widgets';
import { MenuScene } from './menuScene';
import { RoomScene } from './roomScene';
import { TextInputScene } from './textInput';

/** True for addresses that mean "this PC". */
export function isLocalAddress(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1';
  } catch {
    return false;
  }
}

export const ROTATION_NAMES: Record<RotationRule, string> = {
  winnerStays: 'WINNER STAYS',
  loserStays: 'LOSER STAYS',
  fullRotation: 'FULL ROTATION',
  random: 'RANDOM',
};

/** Once the server put us in a room, show it on top of the online menu. */
function enterRoomIfJoined(app: App, menu: Scene): boolean {
  if (!app.online.room || app.top instanceof RoomScene) return false;
  if (app.contains(menu)) app.popTo((s) => s === menu);
  app.push(new RoomScene(app));
  return true;
}

export class OnlineMenuScene implements Scene {
  music: TrackId = 'menu';
  private readonly list: MenuList;
  private connecting = false;
  private lan: LanServerStatus | null = null;
  private lanBusy = false;

  constructor(private readonly app: App) {
    this.list = new MenuList(this.items(), 16, 44, 170, 12, app.menuSounds);
    void this.refreshLan();
  }

  private get settings() {
    return this.app.svc.settings.settings.online;
  }

  private set<K extends keyof App['svc']['settings']['settings']['online']>(k: K, v: App['svc']['settings']['settings']['online'][K]): void {
    this.app.svc.settings.set('online', k, v);
  }

  private async refreshLan(): Promise<void> {
    const api = this.app.svc.host.lanServer;
    if (api) this.lan = await api.status();
  }

  private items(): MenuItem[] {
    const online = () => this.app.online.status === 'online';
    const items: MenuItem[] = [
      { label: 'Player Name', value: () => this.settings.playerName, onConfirm: () => this.editName(), help: 'Shown to other players in rooms.' },
      { label: 'Server', value: () => this.settings.serverUrl.slice(0, 18), onConfirm: () => this.editServer(), help: () => `Lobby server address (host:port or ws/wss URL). Default port ${DEFAULT_SERVER_PORT}.` },
      {
        label: 'Connect',
        value: () => (this.connecting ? '...' : online() ? 'ONLINE' : 'OFFLINE'),
        color: UI.accent,
        onConfirm: () => (online() ? this.disconnect() : void this.connect()),
        help: () => (online() ? `Connected to ${this.app.online.client.serverName}. Confirm to disconnect.` : 'Connect to the lobby server.'),
      },
      { label: 'Browse Rooms', disabled: () => !online(), onConfirm: () => this.app.push(new RoomBrowserScene(this.app, this)), help: 'Public rooms on this server.' },
      { label: 'Create Room', disabled: () => !online(), onConfirm: () => openRoomSettings(this.app, this, null), help: 'Host an up-to-8-player room with a waiting line and spectators.' },
      { label: 'Join by Code', disabled: () => !online(), onConfirm: () => this.joinByCode(), help: 'Private rooms are only reachable with their 6-letter code.' },
      { label: 'Connection', header: true },
    ];
    if (this.app.svc.host.lanServer) {
      items.push({
        label: 'Host Server',
        value: () => (this.lanBusy ? '...' : this.lan?.running ? `ON :${this.lan.port}` : 'OFF'),
        onConfirm: () => void this.toggleLan(),
        help: () =>
          this.lan?.running
            ? `Friends set Server to ${(this.lan.urls[0] ?? 'this PC').replace(/^ws:\/\//, '')} (same Wi-Fi). Internet: forward TCP ${this.lan.port}.`
            : `Host a lobby on this PC (port ${this.settings.lanPort}). If Windows asks, click Allow.`,
      });
    }
    items.push(
      { label: 'Relay Fallback', value: () => (this.settings.relayFallback ? 'ON' : 'OFF'), onLeft: () => this.set('relayFallback', !this.settings.relayFallback), onRight: () => this.set('relayFallback', !this.settings.relayFallback), onConfirm: () => this.set('relayFallback', !this.settings.relayFallback), help: 'If peer-to-peer fails (strict NAT), tunnel game packets through the server. Adds latency.' },
      { label: 'ICE Servers', value: () => `${this.settings.iceServers.length}`, onConfirm: () => this.editIce(), help: 'STUN/TURN for NAT traversal: "stun:host:port" or "turn:host:port|user|pass". Several: separate with spaces.' },
      { label: 'Net HUD', value: () => (this.settings.netHud ? 'ON' : 'OFF'), onLeft: () => this.set('netHud', !this.settings.netHud), onRight: () => this.set('netHud', !this.settings.netHud), onConfirm: () => this.set('netHud', !this.settings.netHud), help: 'Ping / rollback readout during online matches.' },
      { label: 'Save Spectated', value: () => (this.settings.saveSpectatorReplays ? 'ON' : 'OFF'), onLeft: () => this.set('saveSpectatorReplays', !this.settings.saveSpectatorReplays), onRight: () => this.set('saveSpectatorReplays', !this.settings.saveSpectatorReplays), onConfirm: () => this.set('saveSpectatorReplays', !this.settings.saveSpectatorReplays), help: 'Keep replays of matches you watch (partial ones too).' },
      { label: 'Back', onConfirm: () => this.back() },
    );
    return items;
  }

  private editName(): void {
    this.app.push(
      new TextInputScene(this.app, {
        title: 'PLAYER NAME',
        initial: this.settings.playerName,
        maxLength: MAX_NAME_LENGTH,
        validate: (v) => (v.length < 2 ? 'At least 2 characters' : null),
        onDone: (v) => this.set('playerName', v),
      }),
    );
  }

  private editServer(): void {
    this.app.push(
      new TextInputScene(this.app, {
        title: 'LOBBY SERVER',
        initial: this.settings.serverUrl,
        maxLength: 96,
        help: 'e.g. 192.168.1.20  or  wss://beatdown.example.org',
        validate: (v) => (normalizeServerUrl(v, DEFAULT_SERVER_PORT) ? null : 'Not a valid address'),
        onDone: (v) => {
          this.set('serverUrl', v);
          if (this.app.online.status === 'online') this.disconnect();
        },
      }),
    );
  }

  private editIce(): void {
    this.app.push(
      new TextInputScene(this.app, {
        title: 'ICE SERVERS',
        initial: this.settings.iceServers.join(' '),
        maxLength: 240,
        help: 'Empty = LAN / direct only',
        onDone: (v) => this.set('iceServers', v.split(/\s+/).filter(Boolean).slice(0, 8)),
      }),
    );
  }

  private async connect(): Promise<void> {
    const url = normalizeServerUrl(this.settings.serverUrl, DEFAULT_SERVER_PORT);
    if (!url) {
      this.app.toast({ kind: 'error', title: 'Set a server address first' });
      return;
    }
    this.connecting = true;
    try {
      // "localhost" means this PC: start the built-in server first if nobody is hosting here yet.
      const api = this.app.svc.host.lanServer;
      if (isLocalAddress(url) && api && !this.lan?.running) {
        const port = Number(new URL(url).port) || DEFAULT_SERVER_PORT;
        this.lan = await api.start(port, `${this.settings.playerName}'s Server`);
        if (this.lan.running) this.app.toast({ kind: 'info', title: 'Hosting on this PC', detail: this.lan.urls[0] ?? `port ${this.lan.port}` });
      }
      await this.app.online.connect(url, this.settings.playerName);
      this.app.sfx('unlock');
      this.app.toast({ kind: 'info', title: `Connected: ${this.app.online.client.serverName}`, detail: url });
    } catch (e) {
      const why = (e as Error).message;
      const local = isLocalAddress(url);
      const unreachable = /could not reach|timed out|closed/.test(why);
      this.app.toast({
        kind: 'error',
        title: unreachable ? (local ? 'No server on this PC' : 'Nobody is hosting there') : 'Could not connect',
        detail: unreachable ? (local ? 'Turn on Host Server, or enter a friend\'s address' : `Check the address and that the host is on (${new URL(url).host})`).slice(0, 48) : why.slice(0, 48),
      });
    } finally {
      this.connecting = false;
    }
  }

  private disconnect(): void {
    this.app.online.disconnect();
    this.app.toast({ kind: 'info', title: 'Disconnected' });
  }

  private async toggleLan(): Promise<void> {
    const api = this.app.svc.host.lanServer;
    if (!api || this.lanBusy) return;
    this.lanBusy = true;
    try {
      if (this.lan?.running) {
        if (this.app.online.status === 'online' && /localhost|127\.0\.0\.1/.test(this.app.online.client.url)) this.app.online.disconnect();
        this.lan = await api.stop();
        this.app.toast({ kind: 'info', title: 'LAN server stopped' });
      } else {
        this.lan = await api.start(this.settings.lanPort, `${this.settings.playerName} LAN`);
        if (this.lan.running) {
          this.app.toast({ kind: 'info', title: 'LAN server running', detail: this.lan.urls[0] ?? `port ${this.lan.port}` });
          this.set('serverUrl', `localhost:${this.lan.port}`);
          if (this.app.online.status === 'online') this.app.online.disconnect();
          await this.connect();
        } else {
          this.app.toast({ kind: 'error', title: 'LAN server failed', detail: this.lan.error ?? '' });
        }
      }
    } finally {
      this.lanBusy = false;
    }
  }

  private joinByCode(): void {
    this.app.push(
      new TextInputScene(this.app, {
        title: 'ROOM CODE',
        maxLength: 6,
        upper: true,
        allow: /[a-zA-Z0-9]/,
        validate: (v) => (v.length === 6 ? null : '6 characters'),
        onDone: (code) =>
          this.app.push(
            new TextInputScene(this.app, {
              title: `PASSWORD FOR ${code}`,
              maxLength: 16,
              secret: true,
              help: 'Leave empty if the room has no password',
              onDone: (pw) => this.app.online.joinRoom(code, pw || null),
            }),
          ),
      }),
    );
  }

  private back(): void {
    this.app.sfx('ui_back');
    this.app.pop();
  }

  resume(): void {
    void this.refreshLan();
  }

  update(): void {
    if (enterRoomIfJoined(this.app, this)) return;
    if (this.app.ticks % 120 === 0) void this.refreshLan();
    for (const { action } of this.app.actions) {
      if (this.list.handle(action)) continue;
      if (action === 'back') return this.back();
    }
    this.list.pointer(this.app.input.pointer);
  }

  draw(g: CanvasRenderingContext2D): void {
    backdrop(g, this.app.time, '#14306a');
    title(g, 'ONLINE', 'Rooms of up to 8: active ring, waiting line, spectators');
    const l = this.list;
    panel(g, l.x - 6, l.y - 4, l.w + 14, l.rows * l.rowH + 8);
    l.draw(g, this.app.time);
    const sx = l.x + l.w + 16;
    const sw = VW - sx - 10;
    panel(g, sx, l.y - 4, sw, l.rows * l.rowH + 8);
    const on = this.app.online;
    let y = l.y;
    const line = (text: string, color: string = UI.text) => {
      for (const ln of wrapText(text, sw - 8)) {
        drawText(g, ln, sx + 4, y, { color });
        y += 8;
      }
    };
    const st = this.app.onlineStarted ? on.status : 'idle';
    line(st === 'online' ? `ONLINE: ${on.client.serverName}` : st === 'connecting' || this.connecting ? 'CONNECTING...' : 'OFFLINE', st === 'online' ? UI.good : UI.dim);
    if (st === 'online') line(on.client.url, UI.dim);
    if (st === 'closed' && on.client.lastError) line(on.client.lastError, UI.bad);
    y += 4;
    if (this.lan?.running) {
      line(`LAN SERVER ON (${this.lan.clients} connected)`, UI.accent);
      for (const u of this.lan.urls.slice(0, 2)) line(u, UI.info);
      y += 4;
    } else if (this.lan?.error) {
      line(`LAN server: ${this.lan.error}`, UI.bad);
    }
    if (st !== 'online' && !this.lan?.running) {
      line('HOW TO PLAY ONLINE', UI.accent);
      line('1. One player picks Host Server.', UI.text);
      line('2. Everyone else sets Server to the address the host sees, then Connect.', UI.text);
      y += 4;
    }
    line('Matches use rollback netcode over a direct P2P link (WebRTC), with the server as relay fallback.', UI.dim);
    y += 4;
    if (!this.app.svc.host.lanServer) line('LAN hosting needs the desktop app. Or run "npm run server" on any PC.', UI.dim);
    const help = l.helpText();
    if (help) wrapText(help, VW - 20).slice(0, 2).forEach((ln, i) => drawText(g, ln, VW / 2, VH - 32 + i * 9, { color: UI.info, align: 'center' }));
    hint(g, 'Arrows move  Enter select  Esc back');
  }
}

export class RoomBrowserScene implements Scene {
  music: TrackId = 'menu';
  private readonly list: MenuList;
  private seen = -1;

  constructor(private readonly app: App, private readonly menu: Scene) {
    this.list = new MenuList([], 16, 44, 352, 12, app.menuSounds);
    app.online.listRooms();
  }

  private build(): MenuItem[] {
    const on = this.app.online;
    const reg = this.app.svc.registry;
    if (!on.rooms.length) return [{ label: 'No public rooms yet. Create one!', header: true }];
    return on.rooms.map((r) => ({
      label: `${r.locked ? '* ' : ''}${r.name}`,
      color: r.compatible ? (r.inMatch ? UI.accent : UI.text) : '#5a5478',
      value: () => `${r.inMatch ? 'FIGHTING  ' : ''}${r.members}/${r.maxPlayers}`,
      disabled: () => !r.compatible,
      help: () =>
        r.compatible
          ? `Host ${r.hostName}  ${ROTATION_NAMES[r.rotation]}  ${r.stage === 'random' ? 'RANDOM STAGE' : reg.stages.get(r.stage)?.name ?? r.stage}${r.locked ? '  PASSWORD' : ''}   Enter: join  U: watch`
          : 'Different game version, content or sim add-ons: cannot join.',
      onConfirm: () => this.join(r.code, r.locked, false),
      onAux: () => this.join(r.code, r.locked, true),
    }));
  }

  private join(code: string, locked: boolean, spectate: boolean): void {
    if (!locked) return this.app.online.joinRoom(code, null, spectate);
    this.app.push(new TextInputScene(this.app, { title: 'ROOM PASSWORD', maxLength: 16, secret: true, onDone: (pw) => this.app.online.joinRoom(code, pw, spectate) }));
  }

  update(): void {
    const on = this.app.online;
    if (enterRoomIfJoined(this.app, this.menu)) return;
    if (on.status !== 'online') {
      this.app.pop();
      return;
    }
    if (this.app.ticks % 180 === 0) on.listRooms();
    if (this.seen !== on.version) {
      this.seen = on.version;
      this.list.setItems(this.build());
    }
    for (const { action } of this.app.actions) {
      if (this.list.handle(action)) continue;
      if (action === 'aux2') on.listRooms();
      if (action === 'back') {
        this.app.sfx('ui_back');
        this.app.pop();
        return;
      }
    }
    this.list.pointer(this.app.input.pointer);
  }

  draw(g: CanvasRenderingContext2D): void {
    backdrop(g, this.app.time, '#14306a');
    title(g, 'ROOMS', `${this.app.online.client.serverName}: ${this.app.online.rooms.length} public room(s)`);
    const l = this.list;
    panel(g, l.x - 6, l.y - 4, l.w + 14, l.rows * l.rowH + 8);
    l.draw(g, this.app.time);
    const help = l.helpText();
    if (help) wrapText(help, VW - 20).slice(0, 2).forEach((ln, i) => drawText(g, ln, VW / 2, VH - 32 + i * 9, { color: UI.info, align: 'center' }));
    hint(g, 'Enter join  U watch  L refresh  Esc back   * = password');
  }
}

/** Create a room (current = null) or edit the current room's settings (host). */
export function openRoomSettings(app: App, menu: Scene, current: RoomSettingsInput | null): void {
  const reg = app.svc.registry;
  const gp = app.svc.settings.settings.gameplay;
  const stages = ['random', ...reg.stages.keys()];
  const d: Required<RoomSettingsInput> = {
    ringSize: current?.ringSize ?? 2,
    ringRules: current?.ringRules ?? 'ffa',
    name: current?.name ?? `${app.svc.settings.settings.online.playerName} Arena`,
    password: current?.password ?? null,
    visibility: current?.visibility ?? 'public',
    maxPlayers: current?.maxPlayers ?? 8,
    rotation: current?.rotation ?? 'winnerStays',
    stage: current?.stage ?? 'random',
    roundsToWin: current?.roundsToWin ?? gp.roundsToWin,
    roundSeconds: current?.roundSeconds ?? 99,
    competitive: current?.competitive ?? gp.competitive,
    winCap: current?.winCap ?? 0,
    spectatorDelayFrames: current?.spectatorDelayFrames ?? 90,
  };
  const rotations: RotationRule[] = ['winnerStays', 'loserStays', 'fullRotation', 'random'];
  const timers = [99, 60, 30, 0];
  const caps = [0, 1, 2, 3, 5, 10];
  const delays = [0, 30, 60, 90, 180];
  const toggle = <K extends keyof typeof d>(k: K, list: ReadonlyArray<(typeof d)[K]>) => ({
    onLeft: () => (d[k] = cycle(list, d[k], -1)),
    onRight: () => (d[k] = cycle(list, d[k], 1)),
    onConfirm: () => (d[k] = cycle(list, d[k], 1)),
  });
  const items: MenuItem[] = [
    {
      label: 'Room Name',
      value: () => d.name.slice(0, 18),
      onConfirm: () => app.push(new TextInputScene(app, { title: 'ROOM NAME', initial: d.name, maxLength: 24, onDone: (v) => (d.name = v || d.name) })),
    },
    { label: 'Players', value: () => `${d.maxPlayers}`, ...toggle('maxPlayers', [2, 3, 4, 5, 6, 7, 8]), help: 'Room size: fighters in the ring, the rest wait in line or watch.' },
    { label: 'Ring Size', value: () => `${d.ringSize} fighters`, ...toggle('ringSize', [2, 3, 4]), help: 'Fighters per match. 3-4 fighter rings connect everyone to everyone (rollback mesh).' },
    {
      label: 'Ring Rules',
      value: () => (d.ringSize === 2 ? 'VERSUS' : d.ringSize === 3 ? 'FREE-FOR-ALL' : { ffa: 'FREE-FOR-ALL', teams: 'TEAMS 2V2', tag: 'TAG 2V2' }[d.ringRules]),
      ...toggle('ringRules', ['ffa', 'teams', 'tag']),
      disabled: () => d.ringSize !== 4,
      help: 'Rings of 4: free-for-all, 2v2 teams, or 2v2 tag (P1+P2 vs P3+P4; each pony is its own player, Interact + Special tags).',
    },
    { label: 'Rotation', value: () => ROTATION_NAMES[d.rotation], ...toggle('rotation', rotations), help: 'Who leaves the ring after a match.' },
    { label: 'Win Cap', value: () => (d.winCap ? `${d.winCap} wins` : 'NONE'), ...toggle('winCap', caps), help: 'Winner Stays: a champion rotates out after this many wins in a row.' },
    { label: 'Stage', value: () => (d.stage === 'random' ? 'RANDOM' : reg.stages.get(d.stage)?.name ?? d.stage), ...toggle('stage', stages) },
    { label: 'Rounds to Win', value: () => `${d.roundsToWin}`, ...toggle('roundsToWin', [1, 2, 3, 4, 5]) },
    { label: 'Round Timer', value: () => (d.roundSeconds ? `${d.roundSeconds}s` : 'OFF'), ...toggle('roundSeconds', timers) },
    { label: 'Competitive', value: () => (d.competitive ? 'ON' : 'OFF'), ...toggle('competitive', [false, true]), help: 'ON disables type matchup multipliers.' },
    { label: 'Visibility', value: () => d.visibility.toUpperCase(), ...toggle('visibility', ['public', 'private']), help: 'Private rooms are hidden from the browser (join by code).' },
    {
      label: 'Password',
      value: () => (d.password ? '****' : 'NONE'),
      onConfirm: () => app.push(new TextInputScene(app, { title: 'ROOM PASSWORD', initial: d.password ?? '', maxLength: 16, secret: true, help: 'Empty = no password', onDone: (v) => (d.password = v || null) })),
    },
    { label: 'Spectator Delay', value: () => `${(d.spectatorDelayFrames / 60).toFixed(1)}s`, ...toggle('spectatorDelayFrames', delays), help: 'Spectators watch slightly behind live (smooth playback, no peeking help).' },
    {
      label: current ? 'Apply' : 'Create Room',
      color: UI.accent,
      onConfirm: () => {
        if (current) {
          app.online.updateRoom(d);
          app.pop();
        } else {
          app.online.createRoom(d, [...reg.stages.keys()]);
        }
      },
    },
  ];
  const scene: MenuScene = new MenuScene(app, {
    title: current ? 'ROOM SETTINGS' : 'CREATE ROOM',
    subtitle: current ? 'Host only. Applies from the next match.' : 'You become the host',
    items,
    music: 'menu',
  });
  // Switch to the room as soon as the server confirms it.
  const update = scene.update.bind(scene);
  scene.update = () => {
    if (!current && enterRoomIfJoined(app, menu)) return;
    update();
  };
  app.push(scene);
}
