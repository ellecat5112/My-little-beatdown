/**
 * Resolves where the desktop app keeps its writable data.
 *
 * Priority:
 *   1. MLB_DATA_DIR environment variable (testing / power users)
 *   2. Portable mode: a `portable.flag` file next to the executable stores data
 *      in `<exeDir>/UserData`
 *   3. The OS per-user application data directory (Electron `userData`):
 *        Windows: %APPDATA%\My Little Beatdown
 *        macOS:   ~/Library/Application Support/My Little Beatdown
 *        Linux:   ~/.config/My Little Beatdown
 *
 * Bundled engine assets (dist/) are read-only and never written to.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { HostPaths, UserFolder } from '../shared/host-api';

export interface ResolvedPaths extends HostPaths {
  rendererDist: string;
  sampleAddons: string;
}

export function resolvePaths(opts: {
  appUserData: string;
  exePath: string;
  appRoot: string;
  isPackaged: boolean;
}): ResolvedPaths {
  const exeDir = path.dirname(opts.exePath);
  let userData = opts.appUserData;
  let portable = false;
  const envDir = process.env.MLB_DATA_DIR;
  if (envDir && envDir.trim().length > 0) {
    userData = path.resolve(envDir);
  } else if (opts.isPackaged && fs.existsSync(path.join(exeDir, 'portable.flag'))) {
    userData = path.join(exeDir, 'UserData');
    portable = true;
  }
  const rendererDist = path.join(opts.appRoot, 'dist');
  return {
    userData,
    saves: path.join(userData, 'saves'),
    addons: path.join(userData, 'addons'),
    replays: path.join(userData, 'replays'),
    logs: path.join(userData, 'logs'),
    bundled: rendererDist,
    portable,
    rendererDist,
    sampleAddons: path.join(rendererDist, 'addons-sample'),
  };
}

export function folderPath(p: ResolvedPaths, which: UserFolder): string {
  switch (which) {
    case 'userData': return p.userData;
    case 'saves': return p.saves;
    case 'addons': return p.addons;
    case 'replays': return p.replays;
    case 'logs': return p.logs;
  }
}

/** Creates the user-data tree. Returns true when the addons folder was newly created. */
export function ensureUserDirs(p: ResolvedPaths): { firstRun: boolean; addonsCreated: boolean } {
  const firstRun = !fs.existsSync(p.userData);
  const addonsCreated = !fs.existsSync(p.addons);
  for (const dir of [p.userData, p.saves, p.addons, p.replays, p.logs]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return { firstRun, addonsCreated };
}

/**
 * Recursive copy that works when the source is inside an asar archive
 * (Electron patches readdirSync/readFileSync but not cpSync).
 */
export function copyTree(src: string, dst: string): void {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const name of fs.readdirSync(src)) copyTree(path.join(src, name), path.join(dst, name));
  } else {
    if (!fs.existsSync(dst)) fs.writeFileSync(dst, fs.readFileSync(src));
  }
}

/** Version string "1.2.3" -> comparable tuple; junk counts as 0. */
function versionKey(v: unknown): number[] {
  return String(v ?? '0').split('.').map((x) => Number.parseInt(x, 10) || 0);
}
function newer(a: unknown, b: unknown): boolean {
  const [x, y] = [versionKey(a), versionKey(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
}
function readVersion(dir: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'addon.json'), 'utf8'))?.version;
  } catch {
    return undefined;
  }
}

/** Name of the file in the addons folder that remembers which bundled packs were already handed out. */
export const SEEDED_FILE = '.seeded.json';

/**
 * Copies the add-on packs bundled with the game into the user addons folder.
 * Each pack is handed out once: a pack the user deleted is not brought back,
 * so new packs reach existing installs without undoing the user's choices.
 * A pack still installed (or disabled with a leading "_") is replaced when the
 * bundled copy has a higher version. Returns the names copied or updated.
 */
export function seedBundledAddons(sampleSrc: string, addonsDir: string): string[] {
  if (!fs.existsSync(sampleSrc)) return [];
  const seededPath = path.join(addonsDir, SEEDED_FILE);
  let seeded: Record<string, string> = {};
  try {
    const raw = JSON.parse(fs.readFileSync(seededPath, 'utf8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) seeded = raw;
  } catch {
    // Older installs have no record: treat packs that are already there as seeded.
  }
  const out: string[] = [];
  for (const name of fs.readdirSync(sampleSrc)) {
    const src = path.join(sampleSrc, name);
    if (!fs.statSync(src).isDirectory() || !fs.existsSync(path.join(src, 'addon.json'))) continue;
    const version = String(readVersion(src) ?? '0');
    const live = [name, `_${name}`].map((n) => path.join(addonsDir, n)).find((d) => fs.existsSync(d));
    if (live) {
      if (newer(version, readVersion(live))) {
        fs.rmSync(live, { recursive: true, force: true });
        copyTree(src, live);
        out.push(name);
      }
      seeded[name] = version;
    } else if (!(name in seeded)) {
      copyTree(src, path.join(addonsDir, name));
      seeded[name] = version;
      out.push(name);
    }
  }
  fs.writeFileSync(seededPath, JSON.stringify(seeded, null, 2));
  return out;
}

export const ADDONS_README = `My Little Beatdown - Add-On folder
===================================

Drop add-on packs here, one folder per add-on. Each folder needs an
addon.json manifest, e.g.

  addons/
    winter-frost-pack/
      addon.json
      characters/frostbite.json
      ...

Add-ons SUPPLEMENT the game: they register new characters, palettes,
stages, matchup entries, ladders, story chapters, achievements, holidays
and hooks. They never modify the installed engine files, so updating or
reinstalling the game keeps your add-ons (and your saves) safe.

Disable an add-on from Settings > Add-ons, or by renaming its folder to
start with an underscore (e.g. _winter-frost-pack).
`;
