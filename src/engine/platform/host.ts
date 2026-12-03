/**
 * Resolves the platform host: the Electron bridge (window.mlbHost) when
 * running as the installed desktop app, or a browser fallback (localStorage +
 * bundled sample addons) for `npm run dev` / web builds.
 */
import type { AddonListing, DisplayMode, HostInfo, HostPaths, MlbHostApi, UserFolder } from '../../../shared/host-api';
import { isSafeRelativePath } from '../../../shared/host-api';

declare global {
  interface Window {
    mlbHost?: MlbHostApi;
  }
}

const LS_PREFIX = 'mlb:user:';

class WebHost implements MlbHostApi {
  readonly kind = 'web' as const;
  private firstRun = false;

  constructor() {
    try {
      this.firstRun = localStorage.getItem(`${LS_PREFIX}settings.json`) === null;
    } catch {
      this.firstRun = true;
    }
  }

  async getPaths(): Promise<HostPaths> {
    return {
      userData: 'browser localStorage',
      saves: 'localStorage:saves/',
      addons: 'addons-sample/ (bundled, read-only in browser mode)',
      replays: 'localStorage:replays/',
      logs: 'console',
      bundled: location.origin,
      portable: false,
    };
  }

  async getInfo(): Promise<HostInfo> {
    const nav = navigator as Navigator & { deviceMemory?: number };
    return {
      kind: 'web',
      platform: navigator.platform || 'web',
      appVersion: `${__APP_VERSION__}-web`,
      cpuCount: navigator.hardwareConcurrency || 4,
      totalMemMB: (nav.deviceMemory ?? 8) * 1024,
      gpu: null,
      firstRun: this.firstRun,
    };
  }

  async readUserJson(rel: string): Promise<unknown | null> {
    if (!isSafeRelativePath(rel)) return null;
    try {
      const raw = localStorage.getItem(LS_PREFIX + rel);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  async writeUserJson(rel: string, data: unknown): Promise<void> {
    if (!isSafeRelativePath(rel)) throw new Error(`unsafe path ${rel}`);
    try {
      localStorage.setItem(LS_PREFIX + rel, JSON.stringify(data));
    } catch (e) {
      console.warn('[host] localStorage write failed', e);
    }
  }

  async listUserFiles(relDir: string): Promise<string[]> {
    const prefix = `${LS_PREFIX}${relDir}/`;
    const out: string[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(prefix)) out.push(k.slice(prefix.length));
      }
    } catch {
      /* ignore */
    }
    return out;
  }

  async listAddons(): Promise<AddonListing[]> {
    try {
      const idx = (await (await fetch('addons-sample/index.json')).json()) as { folders: string[] };
      return Promise.all(
        idx.folders.map(async (folder) => {
          const baseUrl = `addons-sample/${folder}/`;
          try {
            const res = await fetch(`${baseUrl}addon.json`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return { folder, manifest: await res.json(), manifestError: null, baseUrl };
          } catch (e) {
            return { folder, manifest: null, manifestError: (e as Error).message, baseUrl };
          }
        }),
      );
    } catch {
      return [];
    }
  }

  async openFolder(_which: UserFolder): Promise<void> {
    console.info('[host] Opening folders is only available in the desktop app.');
  }

  async setDisplayMode(mode: DisplayMode): Promise<void> {
    try {
      if (mode === 'windowed') {
        if (document.fullscreenElement) await document.exitFullscreen();
      } else if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      /* fullscreen needs a user gesture in browsers */
    }
  }

  quit(): void {
    window.close();
  }
}

export function getHost(): MlbHostApi {
  return window.mlbHost ?? new WebHost();
}

export async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

/** Dynamic import for addon scripts (bypasses the bundler on purpose). */
export async function importAddonModule(url: string): Promise<{ default?: (api: never) => unknown }> {
  const absolute = new URL(url, location.href).href;
  return import(/* @vite-ignore */ absolute);
}
