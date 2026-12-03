/**
 * Private download hosting for the lobby server: the installers, the
 * game's update files and a small download page, behind a secret link.
 *
 *   GET /get/<key>/            download page (installers for Windows, macOS, Linux)
 *   GET /get/<key>/<file>      a file from the releases folder (installer,
 *                              latest*.yml, web-installer package ...)
 *
 * Anything else under /get/ (wrong key, missing file, sub-folders, dot files)
 * is a plain 404, so the folder can't be listed or guessed. The key is a
 * random string kept in <releases>/.download-key (or MLB_DOWNLOAD_KEY), and
 * the full link is printed when the server starts. Builds made with
 * MLB_UPDATE_URL=<that link> update themselves from here.
 */
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import type { IncomingMessage, ServerResponse } from 'http';
import * as path from 'path';

export interface DownloadsOptions {
  /** Folder holding the release files (copied from electron-builder's release/ folder). */
  dir: string;
  /** Secret path segment; created and saved in `<dir>/.download-key` when omitted. */
  key?: string;
  /** Title on the download page. */
  title?: string;
}

export interface Downloads {
  key: string;
  /** Returns true when the request was for /get/... (handled, even as a 404). */
  handle(req: IncomingMessage, res: ServerResponse): boolean;
}

const TYPES: Record<string, string> = {
  '.exe': 'application/vnd.microsoft.portable-executable',
  '.dmg': 'application/x-apple-diskimage',
  '.zip': 'application/zip',
  '.7z': 'application/x-7z-compressed',
  '.appimage': 'application/octet-stream',
  '.deb': 'application/vnd.debian.binary-package',
  '.yml': 'text/yaml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.blockmap': 'application/octet-stream',
  '.png': 'image/png',
};

export function loadOrCreateKey(dir: string, given?: string): string {
  if (given && /^[A-Za-z0-9_-]{8,128}$/.test(given)) return given;
  if (given) throw new Error('MLB_DOWNLOAD_KEY must be 8-128 letters, digits, - or _');
  const file = path.join(dir, '.download-key');
  try {
    const k = fs.readFileSync(file, 'utf8').trim();
    if (/^[A-Za-z0-9_-]{8,128}$/.test(k)) return k;
  } catch {
    /* first start */
  }
  const k = randomBytes(12).toString('base64url');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, k + '\n', { mode: 0o600 });
  return k;
}

/** The fields we need from an electron-builder latest*.yml. */
export function readLatest(dir: string, file: string): { version: string; path: string } | null {
  try {
    const yml = fs.readFileSync(path.join(dir, file), 'utf8');
    const version = /^version:\s*['"]?([^'"\n]+)['"]?\s*$/m.exec(yml)?.[1];
    const p = /^path:\s*['"]?([^'"\n]+?)['"]?\s*$/m.exec(yml)?.[1];
    return version && p ? { version, path: p } : null;
  } catch {
    return null;
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Installers of the newest version for each OS, from the latest*.yml files. */
export function listInstallers(dir: string): Array<{ os: string; version: string; files: string[] }> {
  const out: Array<{ os: string; version: string; files: string[] }> = [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return out;
  }
  const pick = (os: string, yml: string, exts: string[]) => {
    const latest = readLatest(dir, yml);
    if (!latest) return;
    const files = names.filter((n) => n.includes(latest.version) && exts.some((e) => n.toLowerCase().endsWith(e)) && !n.startsWith('.'));
    if (!files.length && names.includes(latest.path)) files.push(latest.path);
    if (files.length) out.push({ os, version: latest.version, files: files.sort() });
  };
  pick('Windows', 'latest.yml', ['.exe']);
  pick('macOS', 'latest-mac.yml', ['.dmg']);
  pick('Linux', 'latest-linux.yml', ['.appimage', '.deb']);
  return out;
}

function page(title: string, list: ReturnType<typeof listInstallers>): string {
  const rows = list.length
    ? list
        .map(
          (r) =>
            `<section><h2>${esc(r.os)} <small>v${esc(r.version)}</small></h2>${r.files
              .map((f) => `<a class="dl" href="${encodeURIComponent(f)}">${esc(f)}</a>`)
              .join('')}</section>`,
        )
        .join('')
    : '<p>No release uploaded yet.</p>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>
<style>body{margin:0;background:#1a1030;color:#f4ecff;font:16px/1.5 system-ui,sans-serif}main{max-width:640px;margin:0 auto;padding:32px 16px}
h1{color:#ffb0e0;margin:0 0 4px}h2{margin:24px 0 8px;font-size:18px}small{color:#b8a8d8;font-weight:normal}
.dl{display:block;margin:6px 0;padding:10px 14px;border-radius:8px;background:#3a2060;color:#fff;text-decoration:none;word-break:break-all}.dl:hover{background:#5a3090}
p,li{color:#d8c8f0}code{background:#2a1848;padding:1px 4px;border-radius:4px}</style></head><body><main>
<h1>${esc(title)}</h1><p>Private download page. Please don't share this link.</p>${rows}
<h2>Installing</h2><ul>
<li><b>Windows:</b> double-click the Setup .exe. It downloads and installs the game in one go, adds Start menu and desktop shortcuts and starts it. If SmartScreen warns, choose <i>More info</i> → <i>Run anyway</i>. Uninstall from the game (Settings → Data) or Windows Settings → Apps.</li>
<li><b>macOS:</b> open the .dmg and drag the game to Applications. The first time, right-click it → <i>Open</i>. New versions are announced in the game; download them here.</li>
<li><b>Linux:</b> the .AppImage runs as-is (<code>chmod +x</code> it first), or install the .deb.</li>
</ul><p>The game updates itself on Windows and Linux (Settings → Data → Updates).</p></main></body></html>`;
}

export function createDownloads(opts: DownloadsOptions): Downloads {
  const dir = path.resolve(opts.dir);
  fs.mkdirSync(dir, { recursive: true });
  const key = loadOrCreateKey(dir, opts.key);
  const prefix = `/get/${key}/`;
  const title = opts.title ?? 'My Little Beatdown';

  const notFound = (res: ServerResponse) => {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  };

  return {
    key,
    handle(req, res) {
      const url = (req.url ?? '').split('?')[0]!;
      if (!url.startsWith('/get/') && url !== '/get') return false;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' });
        res.end();
        return true;
      }
      if (url === `/get/${key}`) {
        res.writeHead(301, { location: prefix });
        res.end();
        return true;
      }
      if (!url.startsWith(prefix)) return notFound(res), true;
      let name: string;
      try {
        name = decodeURIComponent(url.slice(prefix.length));
      } catch {
        return notFound(res), true;
      }
      if (name === '' || name === 'index.html') {
        const html = page(title, listInstallers(dir));
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' });
        res.end(req.method === 'HEAD' ? undefined : html);
        return true;
      }
      // Flat folder only: no sub-paths, no dot files (the key file), no traversal.
      if (name.includes('/') || name.includes('\\') || name.startsWith('.') || name.includes('\0')) return notFound(res), true;
      const file = path.join(dir, name);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(file);
      } catch {
        return notFound(res), true;
      }
      if (!stat.isFile()) return notFound(res), true;
      const ext = path.extname(name).toLowerCase();
      const yml = ext === '.yml' || ext === '.yaml';
      res.writeHead(200, {
        'content-type': TYPES[ext] ?? 'application/octet-stream',
        'content-length': String(stat.size),
        'accept-ranges': 'none',
        // The update manifests must never be cached; installers are versioned.
        'cache-control': yml ? 'no-store' : 'public, max-age=3600',
        'x-robots-tag': 'noindex',
        ...(yml ? {} : { 'content-disposition': `attachment; filename="${name.replace(/"/g, '')}"` }),
      });
      if (req.method === 'HEAD') {
        res.end();
        return true;
      }
      const stream = fs.createReadStream(file);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
      return true;
    },
  };
}
