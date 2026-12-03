/**
 * Builds the installers with electron-builder (run after `npm run build`).
 *
 *   MLB_UPDATE_URL=http://your.server:7380/get/<key> npm run dist:win
 *
 * With MLB_UPDATE_URL (your private download link, printed by
 * `npm run server -- --releases <dir>`):
 *   - Windows gets the small web installer ("Web Setup"): it downloads the
 *     game from that link while installing, and the installed game updates
 *     itself from the same link.
 *   - macOS / Linux builds check that link for new versions.
 * Without it you get a self-contained offline installer that never checks
 * for updates.
 *
 * Copy everything from release/ (except the *-unpacked folders) into the
 * server's releases folder to publish.
 *
 *   vite-node scripts/dist.ts -- win|mac|linux [--dir]
 */
import { spawnSync } from 'child_process';
import { existsSync, readdirSync, renameSync, rmSync } from 'fs';
import { join } from 'path';

const args = process.argv.slice(2).filter((a) => a !== '--');
const os = args.find((a) => ['win', 'mac', 'linux'].includes(a));
if (!os) {
  console.error('usage: dist.ts win|mac|linux [--dir]');
  process.exit(2);
}
const dirOnly = args.includes('--dir');
const raw = (process.env.MLB_UPDATE_URL ?? '').trim();
let url: string | null = null;
if (raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('not http(s)');
    url = u.toString().replace(/\/+$/, '');
  } catch {
    console.error(`MLB_UPDATE_URL is not a valid http(s) URL: ${raw}`);
    process.exit(2);
  }
}

const targets: Record<string, string[]> = {
  win: dirOnly ? ['--win', 'dir'] : ['--win', url ? 'nsis-web' : 'nsis'],
  // The zip is what the updater reads on macOS; players install from the dmg.
  mac: dirOnly ? ['--mac', 'dir'] : ['--mac', 'dmg', 'zip'],
  linux: dirOnly ? ['--linux', 'dir'] : ['--linux', 'AppImage', 'deb'],
};
const cli = [...targets[os]!, '--publish', 'never'];
if (url) cli.push('-c.publish.provider=generic', `-c.publish.url=${url}`, '-c.publish.useMultipleRangeRequest=false');

console.log(url ? `Building ${os} installers that update from ${url.replace(/\/get\/[^/]+/, '/get/<key>')}` : `Building ${os} offline installers (no MLB_UPDATE_URL: no updates)`);
const r = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['electron-builder', ...cli], { stdio: 'inherit', shell: process.platform === 'win32' });
if (r.status === 0) {
  // The web installer lands in release/nsis-web/: move it next to the other
  // files so publishing is always "copy release/* to the server".
  const sub = join('release', 'nsis-web');
  if (existsSync(sub)) {
    for (const f of readdirSync(sub)) renameSync(join(sub, f), join('release', f));
    rmSync(sub, { recursive: true, force: true });
  }
}
process.exit(r.status ?? 1);
