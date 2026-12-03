/**
 * Self-updates and uninstalling for the desktop app.
 *
 * Updates come from the private download server baked into the build
 * (`MLB_UPDATE_URL` at build time -> resources/app-update.yml), normally the
 * friends' own lobby server (`npm run server -- --releases <dir>`). Nothing
 * is fetched from GitHub or any public service.
 *
 *   Windows  web installer (NSIS) -> updates install in place, then restart
 *   Linux    AppImage / deb       -> updates install in place
 *   macOS    unsigned DMG         -> the game says a new version is out and
 *                                    opens the download page (macOS refuses
 *                                    in-place updates of unsigned apps)
 *
 * The renderer drives it through window.mlbHost.updates (see preload.ts);
 * the game checks once at start-up when "Automatic Updates" is on.
 */
import { spawn } from 'child_process';
import { app, ipcMain, shell, type BrowserWindow } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import type { UninstallInfo, UpdateStatus } from '../shared/host-api';

type Log = (msg: string) => void;

/** The update server URL of this build, or null (dev builds, builds without MLB_UPDATE_URL). */
export function updateFeedUrl(resourcesPath: string): string | null {
  try {
    const yml = fs.readFileSync(path.join(resourcesPath, 'app-update.yml'), 'utf8');
    const m = /^url:\s*['"]?([^'"\n]+?)['"]?\s*$/m.exec(yml);
    return m ? m[1]!.replace(/\/+$/, '') : null;
  } catch {
    return null;
  }
}

export function setupUpdater(getWindow: () => BrowserWindow | null, log: Log): void {
  const feed = app.isPackaged ? updateFeedUrl(process.resourcesPath) : null;
  const page = feed ? `${feed}/` : null;
  const inPlace = process.platform !== 'darwin';
  let status: UpdateStatus = { state: feed ? 'idle' : 'unsupported', current: app.getVersion(), inPlace, page };

  const set = (patch: Partial<UpdateStatus>): UpdateStatus => {
    status = { ...status, ...patch };
    getWindow()?.webContents.send('mlb:update:status', status);
    return status;
  };

  // electron-updater is only loaded for builds that can update.
  let updater: typeof import('electron-updater').autoUpdater | null = null;
  if (feed) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      updater = (require('electron-updater') as typeof import('electron-updater')).autoUpdater;
      updater.autoDownload = false;
      updater.autoInstallOnAppQuit = inPlace;
      // Plain full downloads: simple static hosting is enough on the server.
      updater.disableDifferentialDownload = true;
      updater.logger = { info: (m: unknown) => log(`[update] ${String(m)}`), warn: (m: unknown) => log(`[update] ${String(m)}`), error: (m: unknown) => log(`[update] ${String(m)}`), debug: () => undefined };
      updater.on('checking-for-update', () => set({ state: 'checking', error: undefined }));
      updater.on('update-not-available', () => set({ state: 'none' }));
      updater.on('update-available', (info) => set({ state: 'available', version: info.version }));
      updater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent) }));
      updater.on('update-downloaded', (info) => set({ state: 'ready', version: info.version, percent: 100 }));
      updater.on('error', (err) => set({ state: 'error', error: friendlyError(err) }));
    } catch (e) {
      log(`[update] updater unavailable: ${(e as Error).message}`);
      status = { ...status, state: 'unsupported' };
    }
  }

  ipcMain.handle('mlb:update:status', () => status);
  ipcMain.handle('mlb:update:check', async () => {
    if (!updater) return status;
    try {
      await updater.checkForUpdates();
    } catch (err) {
      set({ state: 'error', error: friendlyError(err) });
    }
    return status;
  });
  ipcMain.handle('mlb:update:download', async () => {
    if (!updater || status.state !== 'available') return status;
    if (!inPlace) {
      if (page) await shell.openExternal(page);
      return status;
    }
    set({ state: 'downloading', percent: 0 });
    try {
      await updater.downloadUpdate();
    } catch (err) {
      set({ state: 'error', error: friendlyError(err) });
    }
    return status;
  });
  ipcMain.on('mlb:update:install', () => {
    if (updater && status.state === 'ready') updater.quitAndInstall(false, true);
  });
  ipcMain.handle('mlb:update:page', async () => {
    if (page) await shell.openExternal(page);
  });

  ipcMain.handle('mlb:uninstall:info', () => uninstallInfo());
  ipcMain.handle('mlb:uninstall:run', () => {
    const exe = windowsUninstaller();
    if (!exe) return false;
    log(`uninstall requested: ${exe}`);
    spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => app.quit(), 300);
    return true;
  });
}

function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|net::ERR/.test(msg)) return 'Update server not reachable';
  if (/404/.test(msg)) return 'No release on the update server yet';
  return msg.split('\n')[0]!.slice(0, 80);
}

/** The NSIS uninstaller next to the installed exe (Windows only). */
function windowsUninstaller(): string | null {
  if (process.platform !== 'win32' || !app.isPackaged) return null;
  const dir = path.dirname(app.getPath('exe'));
  const exe = fs.readdirSync(dir).find((f) => /^Uninstall .*\.exe$/i.test(f));
  return exe ? path.join(dir, exe) : null;
}

function uninstallInfo(): UninstallInfo {
  if (!app.isPackaged) return { canRun: false, howTo: 'This is a source build: just delete the project folder.' };
  if (process.platform === 'win32') {
    return windowsUninstaller()
      ? { canRun: true, howTo: 'Starts the uninstaller (also in Windows Settings > Apps > Installed apps).' }
      : { canRun: false, howTo: 'Remove it from Windows Settings > Apps > Installed apps.' };
  }
  if (process.platform === 'darwin') return { canRun: false, howTo: 'Quit, then drag My Little Beatdown from Applications to the Trash.' };
  if (process.env.APPIMAGE) return { canRun: false, howTo: `Quit and delete ${path.basename(process.env.APPIMAGE)}.` };
  return { canRun: false, howTo: 'Remove it with your package manager: sudo apt remove my-little-beatdown' };
}
