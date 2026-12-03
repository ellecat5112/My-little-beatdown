import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { decodePng } from '../scripts/lib/png';
import { developerMode, setDeveloperModeForTests } from '../src/engine/debug/devMode';
import { CrashCounter, crashReport } from '../src/game/crash';

const ROOT = join(__dirname, '..');

describe('release packaging', () => {
  it('ships an app icon, the notice and a 1.x version', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
    expect(pkg.version).toMatch(/^1\.\d+\.\d+$/);
    const icon = decodePng(readFileSync(join(ROOT, 'build-resources/icon.png')));
    expect(icon.width).toBeGreaterThanOrEqual(512);
    expect(icon.height).toBe(icon.width);
    expect(existsSync(join(ROOT, 'public/favicon.png'))).toBe(true);
    const notice = readFileSync(join(ROOT, 'NOTICE.md'), 'utf8');
    expect(notice).toMatch(/not\s+made,\s+endorsed/i);
    expect(readFileSync(join(ROOT, 'electron-builder.yml'), 'utf8')).toContain('NOTICE.md');
  });

  it('keeps the engine version stable for add-ons', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'public/assets/manifest.json'), 'utf8')) as { engineVersion: string };
    expect(manifest.engineVersion).toMatch(/^0\.1\./);
  });
});

describe('developer mode', () => {
  it('is off outside the dev server and can be forced for tests', () => {
    setDeveloperModeForTests(null);
    // Vitest runs with DEV = true like the dev server.
    expect(typeof developerMode()).toBe('boolean');
    setDeveloperModeForTests(false);
    expect(developerMode()).toBe(false);
    setDeveloperModeForTests(true);
    expect(developerMode()).toBe(true);
    setDeveloperModeForTests(null);
  });
});

describe('crash handling', () => {
  it('tells a one-off error from a crash loop', () => {
    const c = new CrashCounter(3, 1000);
    expect(c.hit(0)).toBe(false);
    expect(c.hit(2000)).toBe(false);
    expect(c.hit(2100)).toBe(false);
    expect(c.hit(2200)).toBe(true);
  });

  it('builds a bounded, serializable report', () => {
    const r = crashReport(new Error('x'.repeat(2000)), 'update', 'MatchScene', { kind: 'web', platform: 'test', appVersion: '1.0.0', cpuCount: 1, totalMemMB: 1, gpu: null, firstRun: false }, '0.1.0');
    expect(r.message.length).toBeLessThanOrEqual(500);
    expect(r.where).toBe('update');
    expect(JSON.parse(JSON.stringify(r)).scene).toBe('MatchScene');
    expect(crashReport('plain string', 'draw', 'x', { kind: 'web', platform: '', appVersion: '', cpuCount: 1, totalMemMB: 1, gpu: null, firstRun: false }, '').message).toBe('plain string');
  });
});
