/**
 * SettingsManager: persistent user settings (<userData>/settings.json).
 *
 * Every option here is PRESENTATION ONLY (render scale, particles, shake,
 * audio, bindings, ...). Nothing in this file is ever read by the
 * deterministic simulation, so a Potato laptop and an Ultra desktop stay
 * 100% netcode-compatible. (Input delay only changes when local inputs are
 * scheduled, which the rollback protocol already accounts for.)
 */
import { USER_FILES, type MlbHostApi } from '../../../shared/host-api';
import type { GameAction } from '../core/input';
import type { SettingsPresetsJson } from '../data/schema';
import type { ColorMode } from '../render/hudTheme';

export type RenderScale = '1x' | '2x' | '3x' | '4x' | 'auto';
export type DisplayModeSetting = 'windowed' | 'borderless' | 'fullscreen';
export type Density = '100' | '50' | 'minimal' | 'off';
export type Intensity = '100' | '50' | 'off';

export interface GraphicsSettings {
  preset: string;
  renderScale: RenderScale;
  displayMode: DisplayModeSetting;
  lowDpiCanvas: boolean;
  particleDensity: Density;
  afterimages: boolean;
  hitFlash: Intensity;
  screenShake: Intensity;
  parallax: 'animated' | 'static';
  vsync: boolean;
  fpsCap: '30' | '60' | '120' | 'unlimited';
  backgroundFps: '30' | '15' | '5' | 'pause';
  perfHud: boolean;
}

export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  synthSfx: boolean;
  muteUnfocused: boolean;
  /** Announcer voice volume (0-100) and on/off. */
  voice: number;
  announcer: boolean;
}

export type KeyBindings = Record<GameAction, string[]>;
export type PadBindings = Record<GameAction, number[]>;

export interface InputSettings {
  keyboard: [KeyBindings, KeyBindings];
  gamepad: [PadBindings, PadBindings];
  /** Analog stick deadzone in percent (0-50). */
  deadzone: number;
  /** Rollback input delay preference in frames (0-4). */
  inputDelay: number;
}

export interface GameplaySettings {
  competitive: boolean;
  roundsToWin: number;
  roundSeconds: number;
  cpuDifficulty: number;
}

export interface OnlineSettings {
  playerName: string;
  /** Last lobby server address ("host:port" or ws(s):// URL). */
  serverUrl: string;
  /** ICE servers: "stun:host:port" or "turn:host:port|user|credential". */
  iceServers: string[];
  /** Tunnel game packets through the lobby server when P2P cannot connect. */
  relayFallback: boolean;
  /** Port for "Host LAN Server" in the desktop app. */
  lanPort: number;
  /** Small ping / rollback readout during online matches. */
  netHud: boolean;
  /** Save replays of matches watched as a spectator (also partial ones). */
  saveSpectatorReplays: boolean;
}

/** Accessibility options (presentation / local input only, like everything here). */
export interface AccessibilitySettings {
  /** HUD palette for color vision deficiencies. */
  colorMode: ColorMode;
  /** Bright outlines and solid panels behind HUD text. */
  highContrastHud: boolean;
  /** No hit flashes or white screen flashes (overrides Hit Flash). */
  reduceFlashing: boolean;
  /** No screen shake, afterimages, animated parallax or scrolling menu backgrounds. */
  reduceMotion: boolean;
  /** Blood, red smears and gory bits in super cutscenes (off: sparkles and confetti instead). */
  cutsceneGore: boolean;
  /** On-screen text for the announcer's lines (shown even with the voice off). */
  captions: boolean;
  largeCaptions: boolean;
  /** Input history next to the health bars in every mode (not only training). */
  inputDisplay: boolean;
  /** One-button specials per local player (P1..P4). */
  simpleInputs: boolean[];
}

export interface UpdateSettings {
  /** Desktop app: look for a new version on the download server at start-up. */
  autoCheck: boolean;
}

export interface DebugSettings {
  sandboxUnlockAll: boolean;
  dateOverride: string | null;
}

export interface Settings {
  version: number;
  graphics: GraphicsSettings;
  audio: AudioSettings;
  input: InputSettings;
  gameplay: GameplaySettings;
  online: OnlineSettings;
  accessibility: AccessibilitySettings;
  updates: UpdateSettings;
  debug: DebugSettings;
}

export const PRESET_KEYS: Array<keyof GraphicsSettings> = [
  'renderScale', 'lowDpiCanvas', 'particleDensity', 'afterimages', 'hitFlash', 'screenShake', 'parallax', 'vsync', 'fpsCap', 'backgroundFps',
];

const DEFAULT_KEYS_P1: KeyBindings = {
  up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
  light: ['KeyJ'], medium: ['KeyK'], heavy: ['KeyL'], special: ['KeyU'], interact: ['KeyI'], awaken: ['KeyO'], start: ['Enter'],
};
const DEFAULT_KEYS_P2: KeyBindings = {
  up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
  light: ['Numpad1', 'Comma'], medium: ['Numpad2', 'Period'], heavy: ['Numpad3', 'Slash'], special: ['Numpad4', 'Semicolon'],
  interact: ['Numpad5', 'Quote'], awaken: ['Numpad6', 'BracketRight'], start: ['NumpadEnter'],
};
// Standard gamepad mapping: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 Back, 9 Start, 12-15 D-pad
const DEFAULT_PAD: PadBindings = {
  up: [12], down: [13], left: [14], right: [15],
  light: [2], medium: [3], heavy: [5], special: [0], interact: [1], awaken: [7], start: [9],
};

export function defaultSettings(): Settings {
  return {
    version: 1,
    graphics: {
      preset: 'balanced', renderScale: 'auto', displayMode: 'windowed', lowDpiCanvas: false, particleDensity: '100',
      afterimages: true, hitFlash: '100', screenShake: '100', parallax: 'animated', vsync: true, fpsCap: '60',
      backgroundFps: '15', perfHud: false,
    },
    audio: { master: 80, music: 60, sfx: 80, synthSfx: true, muteUnfocused: false, voice: 85, announcer: true },
    input: {
      keyboard: [structuredClone(DEFAULT_KEYS_P1), structuredClone(DEFAULT_KEYS_P2)],
      gamepad: [structuredClone(DEFAULT_PAD), structuredClone(DEFAULT_PAD)],
      deadzone: 25,
      inputDelay: 2,
    },
    gameplay: { competitive: false, roundsToWin: 2, roundSeconds: 99, cpuDifficulty: 4 },
    online: {
      playerName: 'Player',
      serverUrl: 'localhost:7380',
      iceServers: ['stun:stun.l.google.com:19302'],
      relayFallback: true,
      lanPort: 7380,
      netHud: true,
      saveSpectatorReplays: true,
    },
    accessibility: {
      colorMode: 'default',
      highContrastHud: false,
      reduceFlashing: false,
      reduceMotion: false,
      cutsceneGore: true,
      captions: false,
      largeCaptions: false,
      inputDisplay: false,
      simpleInputs: [false, false, false, false],
    },
    updates: { autoCheck: true },
    debug: { sandboxUnlockAll: false, dateOverride: null },
  };
}

/** Presentation values derived from settings (permille multipliers). */
export function densityPermille(d: Density): number {
  return d === '100' ? 1000 : d === '50' ? 500 : d === 'minimal' ? 150 : 0;
}
export function intensityPermille(i: Intensity): number {
  return i === '100' ? 1000 : i === '50' ? 500 : 0;
}

function mergeDeep<T>(base: T, over: unknown): T {
  if (!over || typeof over !== 'object' || Array.isArray(base)) return (over as T) ?? base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) {
    const b = (base as Record<string, unknown>)[k];
    if (b !== undefined && typeof b === 'object' && b !== null && !Array.isArray(b)) out[k] = mergeDeep(b, v);
    else if (b === undefined || typeof v === typeof b || (b === null) || v === null) out[k] = v;
  }
  return out as T;
}

export type SettingsListener = (s: Settings, changedPath: string) => void;

export class SettingsManager {
  settings: Settings = defaultSettings();
  private listeners: SettingsListener[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly host: MlbHostApi | null, readonly presets: SettingsPresetsJson) {}

  async load(): Promise<void> {
    const raw = this.host ? await this.host.readUserJson(USER_FILES.settings) : null;
    const base = defaultSettings();
    if (!raw) this.applyPresetValues(base, this.presets.defaultPreset);
    this.settings = raw ? mergeDeep(base, raw) : base;
    this.settings.input.inputDelay = Math.max(0, Math.min(4, this.settings.input.inputDelay | 0));
    this.settings.input.deadzone = Math.max(0, Math.min(50, this.settings.input.deadzone | 0));
    const o = this.settings.online;
    o.lanPort = Math.max(1024, Math.min(65535, o.lanPort | 0)) || 7380;
    if (!Array.isArray(o.iceServers)) o.iceServers = base.online.iceServers;
    o.iceServers = o.iceServers.filter((x) => typeof x === 'string').slice(0, 8);
    const a = this.settings.accessibility;
    a.simpleInputs = [0, 1, 2, 3].map((i) => (Array.isArray(a.simpleInputs) ? a.simpleInputs[i] === true : false));
    if (!['default', 'redGreen', 'blueYellow'].includes(a.colorMode)) a.colorMode = 'default';
    if (!raw) this.save('*');
  }

  onChange(fn: SettingsListener): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  get<K extends keyof Settings>(section: K): Settings[K] {
    return this.settings[section];
  }

  /** Set a value by path, e.g. set('graphics', 'particleDensity', '50'). */
  set<K extends keyof Settings, F extends keyof Settings[K]>(section: K, field: F, value: Settings[K][F]): void {
    (this.settings[section] as Settings[K])[field] = value;
    if (section === 'graphics' && PRESET_KEYS.includes(field as keyof GraphicsSettings)) {
      this.settings.graphics.preset = this.detectPreset();
    }
    this.save(`${String(section)}.${String(field)}`);
  }

  private applyPresetValues(s: Settings, id: string): boolean {
    const p = this.presets.presets.find((x) => x.id === id);
    if (!p) return false;
    for (const k of PRESET_KEYS) {
      if (k in p.graphics) (s.graphics as unknown as Record<string, unknown>)[k] = p.graphics[k];
    }
    s.graphics.preset = id;
    return true;
  }

  applyPreset(id: string): void {
    if (this.applyPresetValues(this.settings, id)) this.save('graphics.preset');
  }

  /** Returns the preset id matching current graphics values, or "custom". */
  detectPreset(): string {
    for (const p of this.presets.presets) {
      if (PRESET_KEYS.every((k) => !(k in p.graphics) || p.graphics[k] === this.settings.graphics[k])) return p.id;
    }
    return 'custom';
  }

  resetBindings(player: 0 | 1): void {
    const d = defaultSettings();
    this.settings.input.keyboard[player] = d.input.keyboard[player];
    this.settings.input.gamepad[player] = d.input.gamepad[player];
    this.save('input.keyboard');
  }

  save(path: string): void {
    for (const l of this.listeners) l(this.settings, path);
    if (!this.host) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.host!.writeUserJson(USER_FILES.settings, this.settings);
    }, 300);
  }
}
