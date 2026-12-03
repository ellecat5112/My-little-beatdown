/**
 * Contract between the platform host (Electron main/preload, or the plain
 * browser fallback) and the engine running in the renderer.
 *
 * Everything the engine *writes* goes through this API into the per-user data
 * directory. Bundled engine assets are read-only and fetched by URL.
 */

export type UserFolder = 'userData' | 'saves' | 'addons' | 'replays' | 'logs';
export type DisplayMode = 'windowed' | 'borderless' | 'fullscreen';

export interface HostPaths {
  /** Root writable directory (OS app-data dir, portable dir, or MLB_DATA_DIR). */
  userData: string;
  saves: string;
  addons: string;
  replays: string;
  logs: string;
  /** Read-only bundled assets location (informational). */
  bundled: string;
  /** True when running from a portable folder (portable.flag next to the exe). */
  portable: boolean;
}

export interface HostInfo {
  kind: 'electron' | 'web';
  platform: string;
  appVersion: string;
  cpuCount: number;
  totalMemMB: number;
  gpu: string | null;
  firstRun: boolean;
}

export interface AddonListing {
  /** Folder name inside the addons directory. */
  folder: string;
  /** Parsed addon.json, or null when it could not be read/parsed. */
  manifest: unknown | null;
  manifestError: string | null;
  /** URL prefix for fetching files of this addon (ends with '/'). */
  baseUrl: string;
}

export interface LanServerStatus {
  running: boolean;
  port: number;
  /** ws:// addresses other players on the network can connect to. */
  urls: string[];
  clients: number;
  rooms: number;
  error: string | null;
}

/** Desktop only: run the lobby server inside the app for LAN play. */
export interface LanServerApi {
  start(port: number, name: string): Promise<LanServerStatus>;
  stop(): Promise<LanServerStatus>;
  status(): Promise<LanServerStatus>;
}

export type UpdateState = 'unsupported' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error';

/** Where the desktop app's self-updater is (electron/updater.ts). */
export interface UpdateStatus {
  state: UpdateState;
  /** Installed version. */
  current: string;
  /** Newer version on the download server, once known. */
  version?: string;
  /** Download progress 0-100 while `downloading`. */
  percent?: number;
  error?: string;
  /**
   * True when the update can be installed in place. False on macOS without
   * code signing: the player downloads the new version from the page instead.
   */
  inPlace: boolean;
  /** The download page for this build (null when the build has no update server). */
  page: string | null;
}

export interface UpdateApi {
  status(): Promise<UpdateStatus>;
  check(): Promise<UpdateStatus>;
  download(): Promise<UpdateStatus>;
  /** Quit, install the downloaded update and start the new version. */
  install(): void;
  openDownloadPage(): Promise<void>;
  onStatus(cb: (s: UpdateStatus) => void): void;
}

export interface UninstallInfo {
  /** True when the app can start its own uninstaller (Windows). */
  canRun: boolean;
  /** What to tell the player (how to uninstall on this OS). */
  howTo: string;
}

export interface UninstallApi {
  info(): Promise<UninstallInfo>;
  /** Start the uninstaller and quit (Windows). */
  run(): Promise<boolean>;
}

export interface MlbHostApi {
  readonly kind: 'electron' | 'web';
  getPaths(): Promise<HostPaths>;
  getInfo(): Promise<HostInfo>;
  /** Read JSON relative to the user data dir (e.g. "saves/profile.json"). */
  readUserJson(rel: string): Promise<unknown | null>;
  /** Atomically write JSON relative to the user data dir (keeps a .bak). */
  writeUserJson(rel: string, data: unknown): Promise<void>;
  listUserFiles(relDir: string): Promise<string[]>;
  listAddons(): Promise<AddonListing[]>;
  openFolder(which: UserFolder): Promise<void>;
  setDisplayMode(mode: DisplayMode): Promise<void>;
  quit(): void;
  /** Present in the desktop app only. */
  readonly lanServer?: LanServerApi;
  /** Desktop app only: self-updates from the download server. */
  readonly updates?: UpdateApi;
  /** Desktop app only. */
  readonly uninstall?: UninstallApi;
}

/** Relative user-data paths used by the engine. */
export const USER_FILES = {
  settings: 'settings.json',
  profile: 'saves/profile.json',
  replaysDir: 'replays',
} as const;

/** Reject anything that could escape the user data directory. */
export function isSafeRelativePath(rel: string): boolean {
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 260) return false;
  if (rel.startsWith('/') || rel.startsWith('\\') || /^[a-zA-Z]:/.test(rel)) return false;
  const parts = rel.split(/[\\/]+/);
  return parts.every((p) => p !== '..' && p !== '' && !p.includes('\0'));
}
