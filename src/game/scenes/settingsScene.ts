/**
 * Settings & Device Optimization tab.
 *
 *   GRAPHICS  presets (Ultra / Balanced / Laptop / Potato / custom), hardware
 *             auto-detect, render scale, window mode, low-DPI canvas,
 *             particles, afterimages, hit flash, shake, parallax, vsync,
 *             FPS cap, background FPS, perf HUD
 *   AUDIO     master / music / SFX sliders, synth SFX, mute when unfocused
 *   CONTROLS  keyboard + gamepad rebinding per player, pad assignment,
 *             deadzone, rollback input delay
 *   GAMEPLAY  competitive mode, rounds, timer, CPU difficulty
 *   DATA      updates, folders, runtime info, uninstall; developer mode adds
 *             sandbox unlock-all and forced date
 *
 * Every option is presentation-only; none of it is read by the simulation.
 */
import type { TrackId } from '../../engine/audio/audioManager';
import { GAME_ACTIONS, type GameAction } from '../../engine/core/input';
import { drawText, wrapText } from '../../engine/render/font';
import { VH, VW } from '../../engine/render/screen';
import { autoDetectPreset } from '../../engine/settings/autodetect';
import { PRESET_KEYS, type AccessibilitySettings, type Density, type DisplayModeSetting, type GraphicsSettings, type Intensity, type RenderScale } from '../../engine/settings/settings';
import type { ColorMode } from '../../engine/render/hudTheme';
import type { UninstallInfo } from '../../../shared/host-api';
import type { App, Scene } from '../app';
import { backdrop, cycle, drawTabs, hint, MenuList, panel, UI, type MenuItem } from '../ui/widgets';
import { developerMode } from '../../engine/debug/devMode';

const TABS = [
  { label: 'GRAPHICS', color: '#ffcc33' },
  { label: 'AUDIO', color: '#7ad0ff' },
  { label: 'CONTROLS', color: '#7ee06a' },
  { label: 'GAMEPLAY', color: '#ff8ad8' },
  { label: 'DATA', color: '#c0a0ff' },
  { label: 'ACCESS', color: '#ffffff' },
];

const SCALES: RenderScale[] = ['auto', '1x', '2x', '3x', '4x'];
const MODES: DisplayModeSetting[] = ['windowed', 'borderless', 'fullscreen'];
const DENSITY: Density[] = ['100', '50', 'minimal', 'off'];
const INTENSITY: Intensity[] = ['100', '50', 'off'];
const CAPS: GraphicsSettings['fpsCap'][] = ['30', '60', '120', 'unlimited'];
const BG: GraphicsSettings['backgroundFps'][] = ['30', '15', '5', 'pause'];
const ROUND_TIMES = [30, 60, 99, 0];

const COLOR_MODES = ['default', 'redGreen', 'blueYellow'] as const;
const COLOR_MODE_NAMES: Record<ColorMode, string> = { default: 'DEFAULT', redGreen: 'RED-GREEN', blueYellow: 'BLUE-YELLOW' };
const SIMPLE_PRESETS: boolean[][] = [
  [false, false, false, false],
  [true, false, false, false],
  [false, true, false, false],
  [true, true, false, false],
  [true, true, true, true],
];
const SIMPLE_NAMES = ['OFF', 'P1', 'P2', 'P1 + P2', 'ALL'];

export class SettingsScene implements Scene {
  music?: TrackId;
  private tab = 0;
  private list: MenuList;
  private player: 0 | 1 = 0;
  private device: 'keyboard' | 'gamepad' = 'keyboard';
  private capturing: GameAction | null = null;
  private detectText: string[] = [];
  private tabRects: Array<[number, number]> = [];
  private uninstall: UninstallInfo | null = null;
  /** Uninstall needs a second press within this time (ms timestamp). */
  private uninstallArmed = 0;

  constructor(private readonly app: App) {
    this.list = new MenuList([], 12, 34, 250, 13, app.menuSounds, 11);
    this.rebuild();
    void app.svc.host.uninstall?.info().then((i) => {
      this.uninstall = i;
      this.rebuild();
    });
  }

  private get s() {
    return this.app.svc.settings.settings;
  }

  private set<K extends keyof GraphicsSettings>(k: K, v: GraphicsSettings[K]): void {
    this.app.svc.settings.set('graphics', k, v);
  }

  private rebuild(): void {
    const items = [this.graphics, this.audio, this.controls, this.gameplay, this.data, this.access][this.tab]!.call(this);
    this.list.setItems(items);
  }

  private toggle(label: string, get: () => boolean, set: (v: boolean) => void, help?: string): MenuItem {
    const flip = () => set(!get());
    return { label, value: () => (get() ? 'ON' : 'OFF'), onLeft: flip, onRight: flip, help };
  }

  private choice<T>(label: string, list: readonly T[], get: () => T, set: (v: T) => void, fmt: (v: T) => string = String, help?: string): MenuItem {
    return { label, value: () => fmt(get()), onLeft: () => set(cycle(list, get(), -1)), onRight: () => set(cycle(list, get(), 1)), help };
  }

  private slider(label: string, get: () => number, set: (v: number) => void, min: number, max: number, stepN: number, help?: string): MenuItem {
    return {
      label,
      value: () => String(get()),
      slider: () => (get() - min) / (max - min),
      onLeft: () => set(Math.max(min, get() - stepN)),
      onRight: () => set(Math.min(max, get() + stepN)),
      help,
    };
  }

  // ------------------------------------------------------------ tabs

  private graphics(): MenuItem[] {
    const sm = this.app.svc.settings;
    const presetIds = [...sm.presets.presets.map((p) => p.id)];
    const g = () => this.s.graphics;
    const pct = (v: string) => (v === 'off' ? 'OFF' : v === 'minimal' ? 'MINIMAL' : `${v}%`);
    return [
      { label: 'PERFORMANCE', header: true },
      {
        label: 'Preset',
        value: () => sm.presets.presets.find((p) => p.id === g().preset)?.name ?? 'Custom',
        onLeft: () => sm.applyPreset(cycle(presetIds, g().preset === 'custom' ? presetIds[0]! : g().preset, -1)),
        onRight: () => sm.applyPreset(cycle(presetIds, g().preset === 'custom' ? presetIds[presetIds.length - 1]! : g().preset, 1)),
        help: () => sm.presets.presets.find((p) => p.id === g().preset)?.description ?? 'Custom: values changed by hand.',
      },
      {
        label: 'Auto-Detect Hardware',
        onConfirm: () => void this.autoDetect(),
        help: 'Runs a short render benchmark plus GPU / CPU / battery checks and applies a preset.',
      },
      { label: 'DISPLAY', header: true },
      this.choice('Render Scale', SCALES, () => g().renderScale, (v) => this.set('renderScale', v), (v) => (v === 'auto' ? 'AUTO-FIT' : v), 'Integer nearest-neighbor scale of the 384x216 canvas. Auto-Fit = largest that fits.'),
      this.choice('Window Mode', MODES, () => g().displayMode, (v) => this.set('displayMode', v), (v) => v.toUpperCase(), 'F11 toggles fullscreen at any time.'),
      this.toggle('Low-DPI Canvas', () => g().lowDpiCanvas, (v) => this.set('lowDpiCanvas', v), 'Ignore high-DPI scaling (big fill-rate savings on 4K laptop panels).'),
      this.toggle('VSync', () => g().vsync, (v) => this.set('vsync', v), 'Desktop app: takes effect after restart. Off + Unlimited cap = lowest latency.'),
      this.choice('FPS Cap', CAPS, () => g().fpsCap, (v) => this.set('fpsCap', v), (v) => (v === 'unlimited' ? 'UNLIMITED' : v), 'Render rate only. The game always simulates at a fixed 60 Hz.'),
      this.choice('Background FPS', BG, () => g().backgroundFps, (v) => this.set('backgroundFps', v), (v) => (v === 'pause' ? 'PAUSE' : v), 'Throttle when the window is unfocused or hidden.'),
      { label: 'EFFECTS', header: true },
      this.choice('Particles', DENSITY, () => g().particleDensity, (v) => this.set('particleDensity', v), pct),
      this.toggle('Afterimages', () => g().afterimages, (v) => this.set('afterimages', v)),
      this.choice('Hit Flash', INTENSITY, () => g().hitFlash, (v) => this.set('hitFlash', v), pct, 'Lower for photosensitivity or performance.'),
      this.choice('Screen Shake', INTENSITY, () => g().screenShake, (v) => this.set('screenShake', v), pct),
      this.choice('Parallax', ['animated', 'static'] as const, () => g().parallax, (v) => this.set('parallax', v), (v) => v.toUpperCase(), 'Static uses pre-rendered cached layers only.'),
      this.toggle('Perf HUD', () => g().perfHud, (v) => this.set('perfHud', v), 'FPS, frame time, sim time, rollback frames and ping (F3).'),
    ];
  }

  private async autoDetect(): Promise<void> {
    this.detectText = ['Benchmarking...'];
    await new Promise((r) => setTimeout(r, 30));
    const res = await autoDetectPreset(this.app.svc.settings.presets, this.app.svc.info);
    this.app.svc.settings.applyPreset(res.presetId);
    const name = this.app.svc.settings.presets.presets.find((p) => p.id === res.presetId)?.name ?? res.presetId;
    this.detectText = [`Recommended: ${name}`, ...res.reasons];
    this.app.toast({ kind: 'info', title: `Preset: ${name}`, detail: `${res.avgFrameMs.toFixed(2)} ms/frame` });
  }

  private audio(): MenuItem[] {
    const a = () => this.s.audio;
    const set = <K extends keyof typeof this.s.audio>(k: K, v: (typeof this.s.audio)[K]) => this.app.svc.settings.set('audio', k, v);
    return [
      { label: 'VOLUME', header: true },
      this.slider('Master', () => a().master, (v) => set('master', v), 0, 100, 5),
      this.slider('Music', () => a().music, (v) => set('music', v), 0, 100, 5),
      { ...this.slider('Sound Effects', () => a().sfx, (v) => set('sfx', v), 0, 100, 5), onAux: () => this.app.sfx('hit_heavy') },
      { ...this.slider('Announcer Voice', () => a().voice, (v) => set('voice', v), 0, 100, 5), onAux: () => this.app.audio.say('Round one! ... Fight!') },
      { label: 'OPTIONS', header: true },
      this.toggle('Synth SFX Fallback', () => a().synthSfx, (v) => set('synthSfx', v), 'Generate retro sound effects with WebAudio when no sample file exists.'),
      this.toggle('Mute When Unfocused', () => a().muteUnfocused, (v) => set('muteUnfocused', v)),
      this.toggle('Announcer', () => a().announcer, (v) => set('announcer', v), 'A synthesized baby-dragon announcer calls rounds, K.O.s and winners.'),
      { label: 'Test Announcer', onConfirm: () => this.app.audio.say('My Little Beatdown! ... Round one! ... Fight!'), help: 'Hear the announcer voice.' },
      { label: 'Test Sounds', onConfirm: () => this.testSounds(), help: 'Plays a short sequence of effects.' },
      {
        label: 'Music Preview',
        value: () => this.app.audio.currentTrack.toUpperCase(),
        onLeft: () => this.app.audio.playMusic(cycle(['menu', 'select', 'match', 'final', 'results'] as const, this.app.audio.currentTrack as 'menu', -1)),
        onRight: () => this.app.audio.playMusic(cycle(['menu', 'select', 'match', 'final', 'results'] as const, this.app.audio.currentTrack as 'menu', 1)),
        help: 'Crossfades between procedural chiptune tracks.',
      },
    ];
  }

  private testSounds(): void {
    ['hit_light', 'hit_medium', 'hit_heavy', 'block', 'super', 'ko'].forEach((id, i) => setTimeout(() => this.app.sfx(id), i * 220));
  }

  private controls(): MenuItem[] {
    const inp = () => this.s.input;
    const sm = this.app.svc.settings;
    const items: MenuItem[] = [
      { label: 'Player', value: () => `P${this.player + 1}`, onLeft: () => this.switchPlayer(), onRight: () => this.switchPlayer() },
      { label: 'Device', value: () => this.device.toUpperCase(), onLeft: () => this.switchDevice(), onRight: () => this.switchDevice() },
    ];
    if (this.device === 'gamepad') {
      const pads = this.app.input.connectedPads();
      items.push({
        label: 'Pad Slot',
        value: () => {
          const i = this.app.input.padForPlayer[this.player];
          return i < 0 ? 'NONE' : `#${i + 1} ${pads[i] ? '' : '(none)'}`;
        },
        onLeft: () => (this.app.input.padForPlayer[this.player] = Math.max(-1, (this.app.input.padForPlayer[this.player] ?? 0) - 1)),
        onRight: () => (this.app.input.padForPlayer[this.player] = Math.min(3, (this.app.input.padForPlayer[this.player] ?? 0) + 1)),
        help: pads.length ? `Connected: ${pads.map((p) => p.slice(0, 24)).join(', ')}` : 'No gamepad detected. Press a button on the pad to wake it.',
      });
    }
    items.push({ label: 'BINDINGS (confirm to rebind, U to clear)', header: true });
    for (const action of GAME_ACTIONS) {
      items.push({
        label: action.toUpperCase(),
        value: () => {
          if (this.capturing === action) return 'PRESS...';
          if (this.device === 'keyboard') return inp().keyboard[this.player][action].map(prettyKey).join(' / ') || '-';
          return inp().gamepad[this.player][action].map((b) => `B${b}`).join(' / ') || '-';
        },
        onConfirm: () => this.capture(action),
        onAux: () => {
          if (this.device === 'keyboard') inp().keyboard[this.player][action] = [];
          else inp().gamepad[this.player][action] = [];
          sm.save('input.keyboard');
        },
      });
    }
    items.push({ label: 'TUNING', header: true });
    items.push(this.slider('Stick Deadzone %', () => inp().deadzone, (v) => sm.set('input', 'deadzone', v), 0, 50, 5));
    items.push(this.slider('Input Delay (frames)', () => inp().inputDelay, (v) => sm.set('input', 'inputDelay', v), 0, 4, 1, 'Online/rollback: frames of local delay. Higher = fewer rollbacks, more latency.'));
    items.push({ label: `Reset P${this.player + 1} Bindings`, onConfirm: () => sm.resetBindings(this.player), color: UI.bad });
    return items;
  }

  private switchPlayer(): void {
    this.player = this.player === 0 ? 1 : 0;
    this.rebuild();
  }

  private switchDevice(): void {
    this.device = this.device === 'keyboard' ? 'gamepad' : 'keyboard';
    this.rebuild();
  }

  private capture(action: GameAction): void {
    this.capturing = action;
    const sm = this.app.svc.settings;
    const player = this.player;
    this.app.input.capture((code, padButton) => {
      this.capturing = null;
      if (code === null && padButton === null) return;
      const inp = sm.settings.input;
      if (code && this.device === 'keyboard') {
        // Remove the key from any other action of this player (no double binds).
        for (const a of GAME_ACTIONS) inp.keyboard[player][a] = inp.keyboard[player][a].filter((k) => k !== code);
        inp.keyboard[player][action] = [code];
      } else if (padButton !== null && this.device === 'gamepad') {
        for (const a of GAME_ACTIONS) inp.gamepad[player][a] = inp.gamepad[player][a].filter((b) => b !== padButton);
        inp.gamepad[player][action] = [padButton];
      }
      sm.save('input.bindings');
      this.app.sfx('ui_select');
    });
  }

  private gameplay(): MenuItem[] {
    const gp = () => this.s.gameplay;
    const sm = this.app.svc.settings;
    return [
      this.toggle('Competitive Mode', () => gp().competitive, (v) => sm.set('gameplay', 'competitive', v), 'ON: no group/type damage or meter bonuses (pure neutral). OFF: matchup chart applies.'),
      this.slider('Rounds to Win', () => gp().roundsToWin, (v) => sm.set('gameplay', 'roundsToWin', v), 1, 5, 1),
      this.choice('Round Timer', ROUND_TIMES, () => gp().roundSeconds, (v) => sm.set('gameplay', 'roundSeconds', v), (v) => (v === 0 ? 'INFINITE' : `${v}s`)),
      this.slider('CPU Difficulty', () => gp().cpuDifficulty, (v) => sm.set('gameplay', 'cpuDifficulty', v), 1, 8, 1),
    ];
  }

  private access(): MenuItem[] {
    const a = () => this.s.accessibility;
    const sm = this.app.svc.settings;
    const set = <K extends keyof AccessibilitySettings>(k: K, v: AccessibilitySettings[K]) => sm.set('accessibility', k, v);
    const simple = () => SIMPLE_PRESETS.findIndex((p) => p.every((v, i) => v === (a().simpleInputs[i] ?? false)));
    const setSimple = (d: number) => {
      const i = simple();
      set('simpleInputs', [...SIMPLE_PRESETS[((i < 0 ? 0 : i) + d + SIMPLE_PRESETS.length) % SIMPLE_PRESETS.length]!]);
    };
    return [
      { label: 'VISION', header: true },
      this.choice('Color Mode', COLOR_MODES, () => a().colorMode, (v) => set('colorMode', v), (v) => COLOR_MODE_NAMES[v], 'HUD colors for color vision deficiency: health, teams and warnings use safe color pairs.'),
      this.toggle('High-Contrast HUD', () => a().highContrastHud, (v) => set('highContrastHud', v), 'White outlines on bars and solid panels behind HUD text.'),
      this.toggle('Reduce Flashing', () => a().reduceFlashing, (v) => set('reduceFlashing', v), 'Turns off hit flashes and white screen flashes (photosensitivity).'),
      this.toggle('Reduce Motion', () => a().reduceMotion, (v) => set('reduceMotion', v), 'No screen shake, afterimages, animated backgrounds or scrolling menus.'),
      this.toggle('Cutscene Gore', () => a().cutsceneGore, (v) => set('cutsceneGore', v), 'Blood and red smears in super cutscenes. Off: sparkles, confetti and stars instead.'),
      { label: 'HEARING', header: true },
      this.toggle('Announcer Captions', () => a().captions, (v) => set('captions', v), "On-screen text for the announcer's calls (works with the voice off too)."),
      this.toggle('Large Captions', () => a().largeCaptions, (v) => set('largeCaptions', v), 'Double-size caption text.'),
      { label: 'CONTROLS', header: true },
      {
        label: 'Simple Inputs',
        value: () => SIMPLE_NAMES[simple()] ?? 'CUSTOM',
        onLeft: () => setSimple(-1),
        onRight: () => setSimple(1),
        help: 'Special + direction does special moves without motions: S, fwd+S, back+S, down+S (add L/M/H to pick strength). Works online.',
      },
      this.toggle('Input Display', () => a().inputDisplay, (v) => set('inputDisplay', v), 'Show the input history in every match, not only training (next match).'),
    ];
  }

  private data(): MenuItem[] {
    const sm = this.app.svc.settings;
    const eco = this.app.svc.economy;
    const dates = eco.clock.debugDates();
    const opts = [null, ...dates.map((d) => d.date)];
    const testing: MenuItem[] = [
      { label: 'ECONOMY / TESTING', header: true },
      this.toggle('Sandbox: Unlock All', () => this.s.debug.sandboxUnlockAll, (v) => sm.set('debug', 'sandboxUnlockAll', v), 'Use every fighter and palette without buying. Purchases are not affected.'),
      {
        label: 'Forced Date',
        value: () => this.s.debug.dateOverride ?? 'REAL CLOCK',
        onLeft: () => sm.set('debug', 'dateOverride', cycle(opts, this.s.debug.dateOverride, -1)),
        onRight: () => sm.set('debug', 'dateOverride', cycle(opts, this.s.debug.dateOverride, 1)),
        help: () => {
          const ev = eco.activeEvents().map((e) => e.holiday.name).join(', ');
          return `Test holidays and gifts. Active now: ${ev || 'none'} (today ${eco.clock.todayKey()})`;
        },
      },
    ];
    const up = this.app.updates;
    const updates: MenuItem[] = !up.supported
      ? []
      : [
          { label: 'UPDATES', header: true },
          this.toggle('Automatic Updates', () => this.s.updates.autoCheck, (v) => sm.set('updates', 'autoCheck', v), 'Check the download server at start-up and download new versions in the background.'),
          { label: 'Check for Updates', value: () => up.label(), onConfirm: () => void up.act(), help: () => up.help() },
          ...(up.status?.page ? [{ label: 'Open Download Page', onConfirm: () => void this.app.svc.host.updates?.openDownloadPage(), help: 'The page your friends download the installer from.' }] : []),
        ];
    const un = this.uninstall;
    const uninstall: MenuItem[] = !un
      ? []
      : [
          { label: 'UNINSTALL', header: true },
          un.canRun
            ? {
                label: 'Uninstall Game',
                color: UI.bad,
                value: () => (performance.now() < this.uninstallArmed ? 'PRESS AGAIN' : ''),
                onConfirm: () => {
                  if (performance.now() < this.uninstallArmed) void this.app.svc.host.uninstall?.run();
                  else this.uninstallArmed = performance.now() + 3000;
                },
                help: un.howTo,
              }
            : { label: 'How to Uninstall', value: () => '', help: un.howTo },
        ];
    return [
      ...updates,
      ...(developerMode() ? testing : []),
      { label: 'FOLDERS', header: true },
      { label: 'Open User Data Folder', onConfirm: () => void this.app.svc.host.openFolder('userData'), help: () => this.app.svc.paths.userData },
      { label: 'Open Add-ons Folder', onConfirm: () => void this.app.svc.host.openFolder('addons'), help: () => this.app.svc.paths.addons },
      { label: 'Open Saves Folder', onConfirm: () => void this.app.svc.host.openFolder('saves'), help: () => this.app.svc.paths.saves },
      { label: 'Open Replays Folder', onConfirm: () => void this.app.svc.host.openFolder('replays'), help: () => this.app.svc.paths.replays },
      {
        label: 'Runtime',
        value: () => `${this.app.svc.info.kind} ${this.app.svc.engineVersion}`,
        help: () => `${this.app.svc.info.platform}, ${this.app.svc.info.cpuCount} threads${this.app.svc.paths.portable ? ', PORTABLE mode' : ''}`,
      },
      {
        label: 'About',
        value: () => `v${this.app.svc.info.appVersion}`,
        help: 'Unofficial, non-commercial fan game, not affiliated with Hasbro. My Little Pony belongs to Hasbro. Credits: NOTICE.md.',
      },
      ...uninstall,
    ];
  }

  // ------------------------------------------------------------ loop

  update(): void {
    if (this.app.input.capturing) return;
    for (const { action } of this.app.actions) {
      if (action === 'tabL' || action === 'tabR') {
        this.switchTab(action === 'tabL' ? -1 : 1);
        continue;
      }
      if (this.list.handle(action)) continue;
      if (action === 'back') {
        this.app.sfx('ui_back');
        this.app.pop();
        return;
      }
    }
    const p = this.app.input.pointer;
    if (p.clicked && p.y >= 18 && p.y < 30) {
      const t = this.tabRects.findIndex(([x, w]) => p.x >= x && p.x < x + w);
      if (t >= 0) this.switchTab(t - this.tab);
      return;
    }
    this.list.pointer(p);
    if (p.rightClicked) this.app.pop();
  }

  private switchTab(d: number): void {
    this.tab = (this.tab + d + TABS.length) % TABS.length;
    this.list.index = 0;
    this.list.scroll = 0;
    this.rebuild();
    this.app.sfx('ui_tab');
  }

  draw(g: CanvasRenderingContext2D): void {
    backdrop(g, this.app.time, '#1a2a40');
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(0, 0, VW, 16);
    drawText(g, 'SETTINGS & DEVICE OPTIMIZATION', 4, 4, { color: UI.accent });
    drawText(g, 'Q/E: tabs', VW - 4, 4, { color: UI.dim, align: 'right' });
    this.tabRects = drawTabs(g, TABS, this.tab, 18);
    panel(g, 6, 32, 262, 13 * 11 + 4);
    this.list.draw(g, this.app.time);
    // Side info panel
    const sx = 276;
    panel(g, sx, 32, VW - sx - 4, 13 * 11 + 4);
    const lines: Array<[string, string]> = [];
    if (this.tab === 0) {
      const gset = this.s.graphics;
      lines.push(['PRESET VALUES', UI.accent]);
      for (const k of PRESET_KEYS) lines.push([`${k}: ${String(gset[k])}`, UI.dim]);
      lines.push([`scale x${this.app.screen.scale} dpr ${this.app.screen.dpr}`, UI.info]);
      for (const t of this.detectText) lines.push([t, UI.good]);
    } else if (this.tab === 2) {
      lines.push(['MENU KEYS', UI.accent], ['Move: WASD/arrows', UI.dim], ['OK: J / Enter', UI.dim], ['Back: K / Esc', UI.dim], ['Aux: U  Aux2: L', UI.dim], ['Tabs: Q / E', UI.dim], ['Gamepad: A/B/X/Y', UI.dim], ['LB/RB tabs', UI.dim]);
      lines.push(['IN MATCH', UI.accent], ['L M H S + I/A', UI.dim], ['I: interact', UI.dim], ['A: Awakening', UI.dim]);
    } else if (this.tab === 5) {
      lines.push(['ACCESSIBILITY', UI.accent], ['Local only: works', UI.dim], ['online and in', UI.dim], ['replays without', UI.dim], ['the others having', UI.dim], ['the same setting.', UI.dim]);
    } else if (this.tab === 4) {
      const p = this.app.svc.paths;
      lines.push(['USER DATA', UI.accent]);
      for (const l of wrapText(p.userData, VW - sx - 12)) lines.push([l, UI.dim]);
      lines.push(['Bundled assets are read-only;', UI.dim], ['saves, replays, settings', UI.dim], ['and add-ons live here.', UI.dim]);
    } else {
      lines.push(['All settings are', UI.dim], ['presentation-only and', UI.dim], ['never affect the', UI.dim], ['deterministic sim or', UI.dim], ['netplay sync.', UI.dim]);
    }
    lines.slice(0, 17).forEach(([t, c], i) => drawText(g, t.slice(0, 17), sx + 4, 36 + i * 8, { color: c }));
    const help = this.list.helpText();
    if (help) wrapText(help, VW - 16).slice(0, 2).forEach((l, i) => drawText(g, l, 8, VH - 30 + i * 9, { color: UI.info }));
    hint(g, this.app.input.capturing ? 'Press a key / pad button to bind (Esc cancels)' : 'Left/Right change  Confirm select  Esc back');
  }
}

function prettyKey(code: string): string {
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, '').replace(/^Numpad/, 'Num');
}
