/**
 * Electron main process: window, custom protocols, persistent user data and
 * IPC bridge. The game simulation never runs here; it lives in the renderer.
 */
import { app, BrowserWindow, ipcMain, net, protocol, shell, screen } from 'electron';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { isSafeRelativePath, type AddonListing, type DisplayMode, type HostInfo, type LanServerStatus, type UserFolder } from '../shared/host-api';
import { startLobbyServer, type RunningServer } from '../server/wsServer';
import { ADDONS_README, copyTree, ensureUserDirs, folderPath, resolvePaths, type ResolvedPaths } from './paths';
import { setupUpdater } from './updater';

const VIRTUAL_W = 384;
const VIRTUAL_H = 216;

// Custom schemes must be registered before `ready`.
//  app://game/...        -> bundled read-only renderer build (dist/)
//  mlb-addon://local/... -> files inside the *user* addons folder
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: 'mlb-addon', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

// Compiled to dist-electron/electron/main.js -> project/app root is two levels up.
const appRoot = path.join(__dirname, '..', '..');
const paths: ResolvedPaths = resolvePaths({
  appUserData: app.getPath('userData'),
  exePath: app.getPath('exe'),
  appRoot,
  isPackaged: app.isPackaged,
});
// Keep Chromium caches inside our data dir too (portable mode friendly).
app.setPath('userData', paths.userData);

const dirState = ensureUserDirs(paths);
if (dirState.addonsCreated) {
  fs.writeFileSync(path.join(paths.addons, 'README.txt'), ADDONS_README);
  // Seed the sample pack the first time only; users may delete it freely.
  const devSample = path.join(appRoot, 'public', 'addons-sample');
  const sampleSrc = fs.existsSync(paths.sampleAddons) ? paths.sampleAddons : devSample;
  if (fs.existsSync(sampleSrc)) {
    for (const name of fs.readdirSync(sampleSrc)) {
      const src = path.join(sampleSrc, name);
      if (fs.statSync(src).isDirectory()) copyTree(src, path.join(paths.addons, name));
    }
  }
}

// Frame pacing switches must be applied before the GPU process starts, so the
// VSync preference is read from settings.json at launch ("restart required").
function readSettingsEarly(): { vsync: boolean } {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(paths.userData, 'settings.json'), 'utf8'));
    return { vsync: raw?.graphics?.vsync !== false };
  } catch {
    return { vsync: true };
  }
}
if (!readSettingsEarly().vsync) {
  app.commandLine.appendSwitch('disable-gpu-vsync');
  app.commandLine.appendSwitch('disable-frame-rate-limit');
}

function resolveInside(root: string, rel: string): string | null {
  if (!isSafeRelativePath(rel)) return null;
  const full = path.resolve(root, rel);
  const rootResolved = path.resolve(root) + path.sep;
  return full.startsWith(rootResolved) ? full : null;
}

function writeJsonAtomic(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  if (fs.existsSync(file)) {
    try { fs.copyFileSync(file, `${file}.bak`); } catch { /* best effort */ }
  }
  fs.renameSync(tmp, file);
}

function readJsonWithBackup(file: string): unknown | null {
  for (const candidate of [file, `${file}.bak`]) {
    try {
      if (fs.existsSync(candidate)) return JSON.parse(fs.readFileSync(candidate, 'utf8'));
    } catch {
      /* corrupted: fall through to backup */
    }
  }
  return null;
}

let mainWindow: BrowserWindow | null = null;

function registerProtocols(): void {
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (rel === '') rel = 'index.html';
    const full = resolveInside(paths.rendererDist, rel);
    if (!full) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(full).toString());
  });
  protocol.handle('mlb-addon', (request) => {
    const url = new URL(request.url);
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const full = resolveInside(paths.addons, rel);
    if (!full || !fs.existsSync(full)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(full).toString());
  });
}

function listAddons(): AddonListing[] {
  const out: AddonListing[] = [];
  if (!fs.existsSync(paths.addons)) return out;
  for (const folder of fs.readdirSync(paths.addons).sort()) {
    const dir = path.join(paths.addons, folder);
    if (!fs.statSync(dir).isDirectory()) continue;
    const manifestFile = path.join(dir, 'addon.json');
    let manifest: unknown | null = null;
    let manifestError: string | null = null;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    } catch (e) {
      manifestError = fs.existsSync(manifestFile) ? `Invalid JSON: ${(e as Error).message}` : 'Missing addon.json';
    }
    out.push({ folder, manifest, manifestError, baseUrl: `mlb-addon://local/${encodeURIComponent(folder)}/` });
  }
  return out;
}

function setDisplayMode(mode: DisplayMode): void {
  const win = mainWindow;
  if (!win) return;
  // Chromium has no exclusive fullscreen; both fullscreen modes are
  // borderless windows covering the display. "fullscreen" additionally uses
  // the native fullscreen space on macOS.
  if (mode === 'windowed') {
    if (process.platform === 'darwin') win.setSimpleFullScreen(false);
    win.setFullScreen(false);
    win.setMenuBarVisibility(true);
  } else if (mode === 'borderless') {
    win.setMenuBarVisibility(false);
    if (process.platform === 'darwin') win.setSimpleFullScreen(true);
    else win.setFullScreen(true);
  } else {
    win.setMenuBarVisibility(false);
    win.setFullScreen(true);
  }
}

// ------------------------------------------------------------- LAN server
// "Host LAN Server" runs the same lobby/signaling server as `npm run server`
// inside the app, listening on all interfaces so friends on the network can
// join with this machine's IP address.
let lanServer: RunningServer | null = null;
let lanError: string | null = null;

function lanStatus(): LanServerStatus {
  const st = lanServer?.lobby.stats;
  return {
    running: !!lanServer,
    port: lanServer?.port ?? 0,
    urls: lanServer ? lanServer.lanUrls() : [],
    clients: st?.clients ?? 0,
    rooms: st?.rooms ?? 0,
    error: lanError,
  };
}

async function startLan(port: number, name: string): Promise<LanServerStatus> {
  if (lanServer) return lanStatus();
  lanError = null;
  const p = Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 7380;
  try {
    lanServer = await startLobbyServer({ port: p, host: '0.0.0.0', name: typeof name === 'string' ? name : 'LAN Server' });
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    lanError = err.code === 'EADDRINUSE' ? `port ${p} is already in use` : err.message;
  }
  return lanStatus();
}

async function stopLan(): Promise<LanServerStatus> {
  const s = lanServer;
  lanServer = null;
  if (s) await s.close();
  return lanStatus();
}

function registerIpc(): void {
  ipcMain.handle('mlb:getPaths', () => {
    const { rendererDist: _r, sampleAddons: _s, ...pub } = paths;
    return pub;
  });
  ipcMain.handle('mlb:getInfo', async (): Promise<HostInfo> => {
    let gpu: string | null = null;
    try {
      const info = (await app.getGPUInfo('basic')) as { gpuDevice?: Array<{ active?: boolean; vendorId?: number; deviceId?: number; driverVendor?: string }> };
      const dev = info.gpuDevice?.find((d) => d.active) ?? info.gpuDevice?.[0];
      if (dev) gpu = `${dev.driverVendor ?? 'vendor'}:${(dev.vendorId ?? 0).toString(16)}:${(dev.deviceId ?? 0).toString(16)}`;
    } catch { /* ignore */ }
    return {
      kind: 'electron',
      platform: process.platform,
      appVersion: app.getVersion(),
      cpuCount: os.cpus().length,
      totalMemMB: Math.round(os.totalmem() / (1024 * 1024)),
      gpu,
      firstRun: dirState.firstRun,
    };
  });
  ipcMain.handle('mlb:readUserJson', (_e, rel: string) => {
    const full = resolveInside(paths.userData, rel);
    return full ? readJsonWithBackup(full) : null;
  });
  ipcMain.handle('mlb:writeUserJson', (_e, rel: string, data: unknown) => {
    const full = resolveInside(paths.userData, rel);
    if (!full) throw new Error(`Refusing to write outside user data: ${rel}`);
    writeJsonAtomic(full, data);
  });
  ipcMain.handle('mlb:listUserFiles', (_e, relDir: string) => {
    const full = resolveInside(paths.userData, relDir);
    if (!full || !fs.existsSync(full)) return [];
    return fs.readdirSync(full).filter((n) => !n.endsWith('.tmp'));
  });
  ipcMain.handle('mlb:listAddons', () => listAddons());
  ipcMain.handle('mlb:openFolder', async (_e, which: UserFolder) => {
    const dir = folderPath(paths, which);
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
  });
  ipcMain.handle('mlb:setDisplayMode', (_e, mode: DisplayMode) => setDisplayMode(mode));
  ipcMain.on('mlb:quit', () => app.quit());
  ipcMain.handle('mlb:lan:start', (_e, port: number, name: string) => startLan(port, name));
  ipcMain.handle('mlb:lan:stop', () => stopLan());
  ipcMain.handle('mlb:lan:status', () => lanStatus());
}

function createWindow(): void {
  const work = screen.getPrimaryDisplay().workAreaSize;
  // Largest integer multiple of the virtual resolution that fits the screen.
  const scale = Math.max(2, Math.min(Math.floor((work.width * 0.9) / VIRTUAL_W), Math.floor((work.height * 0.9) / VIRTUAL_H)));
  mainWindow = new BrowserWindow({
    width: VIRTUAL_W * scale,
    height: VIRTUAL_H * scale,
    minWidth: VIRTUAL_W,
    minHeight: VIRTUAL_H,
    useContentSize: true,
    backgroundColor: '#07060b',
    title: 'My Little Beatdown',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The engine throttles itself (Settings > Background FPS) so netplay can
      // keep simulating while the window is unfocused.
      backgroundThrottling: false,
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  const devUrl = process.env.MLB_DEV_SERVER;
  // Developer mode (testing cheats) for source builds, or MLB_DEV=1 on a packaged one.
  const dev = !app.isPackaged || process.env.MLB_DEV === '1' ? '?dev=1' : '';
  if (devUrl) void mainWindow.loadURL(devUrl);
  else void mainWindow.loadURL(`app://game/index.html${dev}`);
  // A crashed or killed renderer is logged and reloaded instead of leaving a blank window.
  let reloads = 0;
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    logMain(`renderer gone: ${details.reason} (exit ${details.exitCode})`);
    if (details.reason === 'clean-exit' || !mainWindow || reloads++ >= 3) return;
    mainWindow.reload();
  });
  mainWindow.webContents.on('unresponsive', () => logMain('renderer unresponsive'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

/** Append a line to logs/main.log in the user data folder (never throws). */
function logMain(msg: string): void {
  try {
    fs.mkdirSync(paths.logs, { recursive: true });
    fs.appendFileSync(path.join(paths.logs, 'main.log'), `${new Date().toISOString()} ${msg}\n`);
  } catch {
    /* nowhere left to log */
  }
}

process.on('uncaughtException', (err) => logMain(`uncaughtException: ${err.stack ?? err.message}`));
process.on('unhandledRejection', (reason) => logMain(`unhandledRejection: ${reason instanceof Error ? reason.stack : String(reason)}`));

app.whenReady().then(() => {
  registerProtocols();
  registerIpc();
  setupUpdater(() => mainWindow, logMain);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  void stopLan();
});
