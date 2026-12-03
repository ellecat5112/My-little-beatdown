import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDownloads, listInstallers, loadOrCreateKey } from '../server/downloads';
import { startLobbyServer, type RunningServer } from '../server/wsServer';

describe('private downloads on the lobby server', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mlb-dl-'));
  let server: RunningServer;
  let base: string;
  let key: string;

  beforeAll(async () => {
    writeFileSync(join(dir, 'latest.yml'), "version: 1.2.0\nfiles:\n  - url: My Little Beatdown Web Setup 1.2.0.exe\npath: My Little Beatdown Web Setup 1.2.0.exe\nsha512: abc\n");
    writeFileSync(join(dir, 'My Little Beatdown Web Setup 1.2.0.exe'), 'MZ-stub');
    writeFileSync(join(dir, 'My Little Beatdown Web Setup 1.1.0.exe'), 'old');
    writeFileSync(join(dir, 'my-little-beatdown-1.2.0-x64.nsis.7z'), '7z-package');
    writeFileSync(join(dir, 'latest-linux.yml'), "version: 1.2.0\npath: My Little Beatdown-1.2.0.AppImage\n");
    writeFileSync(join(dir, 'My Little Beatdown-1.2.0.AppImage'), 'ELF');
    writeFileSync(join(dir, 'my-little-beatdown_1.2.0_amd64.deb'), 'deb');
    const downloads = createDownloads({ dir, title: 'Friday Ponies' });
    key = downloads.key;
    server = await startLobbyServer({ port: 0, host: '127.0.0.1', name: 'test', downloads });
    base = `http://127.0.0.1:${server.port}`;
  });
  afterAll(async () => {
    await server.close();
  });

  it('keeps a stable secret key in the releases folder', () => {
    expect(key).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(readFileSync(join(dir, '.download-key'), 'utf8').trim()).toBe(key);
    expect(loadOrCreateKey(dir)).toBe(key);
    expect(() => loadOrCreateKey(dir, 'bad key!')).toThrow();
  });

  it('lists only the newest installers per OS', () => {
    const list = listInstallers(dir);
    expect(list.map((r) => r.os)).toEqual(['Windows', 'Linux']);
    expect(list[0]!.files).toEqual(['My Little Beatdown Web Setup 1.2.0.exe']);
    expect(list[1]!.files).toEqual(['My Little Beatdown-1.2.0.AppImage', 'my-little-beatdown_1.2.0_amd64.deb']);
  });

  it('serves the page and the files behind the key only', async () => {
    const pageRes = await fetch(`${base}/get/${key}/`);
    expect(pageRes.status).toBe(200);
    const html = await pageRes.text();
    expect(html).toContain('Friday Ponies');
    expect(html).toContain('Web%20Setup%201.2.0.exe');
    expect(html).not.toContain('1.1.0');

    const exe = await fetch(`${base}/get/${key}/${encodeURIComponent('My Little Beatdown Web Setup 1.2.0.exe')}`);
    expect(exe.status).toBe(200);
    expect(await exe.text()).toBe('MZ-stub');

    const yml = await fetch(`${base}/get/${key}/latest.yml`);
    expect(yml.headers.get('cache-control')).toBe('no-store');
    expect(await yml.text()).toContain('version: 1.2.0');

    // the old lobby health route still works
    expect((await fetch(`${base}/health`)).status).toBe(200);
  });

  it('gives nothing away without the right key', async () => {
    for (const path of ['/get/', '/get/wrongkey12345/', `/get/wrongkey12345/latest.yml`, `/get/${key}/.download-key`, `/get/${key}/..%2Fsecret`, `/get/${key}/%2e%2e/x`, `/get/${key}/missing.exe`]) {
      const r = await fetch(base + path, { redirect: 'manual' });
      expect(r.status, path).toBe(404);
    }
    const r = await fetch(`${base}/get/${key}`, { redirect: 'manual' });
    expect(r.status).toBe(301);
  });
});
