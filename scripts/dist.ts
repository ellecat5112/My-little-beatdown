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
 * --dev builds the DEV edition (run `npm run build` with MLB_DEV_BUILD=1
 * first, or use `npm run dist:win:dev`): "My Little Beatdown DEV", its own
 * app id, shortcuts and save folder, so it installs next to the normal game.
 * Developer tools are always on (Main Menu > Dev Tools: any amount of bits)
 * and it never checks for updates.
 *
 *   vite-node scripts/dist.ts -- win|mac|linux [--dir] [--dev]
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
const dev = args.includes('--dev');
// The DEV edition never updates (an update would replace it with the normal game).
const raw = dev ? '' : (process.env.MLB_UPDATE_URL ?? '').trim();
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
if (dev) {
  const name = 'My Little Beatdown DEV';
  cli.push(
    `-c.productName=${name}`,
    '-c.appId=com.mylittlebeatdown.engine.dev',
    // The packaged package.json names the app: its own %APPDATA% save folder.
    `-c.extraMetadata.productName=${name}`,
    '-c.extraMetadata.name=my-little-beatdown-dev',
    `-c.nsis.shortcutName=${name}`,
    '-c.linux.executableName=my-little-beatdown-dev',
  );
}

if (dev) console.log('DEV edition: developer tools on, separate install and save folder, no updates');
console.log(url ? `Building ${os} installers that update from ${url.replace(/\/get\/[^/]+/, '/get/<key>')}` : `Building ${os} offline installers (no MLB_UPDATE_URL: no updates)`);
// Windows runs npx.cmd through the shell, which splits arguments on spaces:
// quote the ones that have them ("-c.productName=My Little Beatdown DEV").
const win = process.platform === 'win32';
const builderArgs = ['electron-builder', ...cli].map((a) => (win && /\s/.test(a) ? `"${a}"` : a));
const r = spawnSync(win ? 'npx.cmd' : 'npx', builderArgs, { stdio: 'inherit', shell: win });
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
