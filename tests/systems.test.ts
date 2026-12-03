import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { parseCommandInput, pushInput, matchCommand, BUF_LEN } from '../src/engine/sim/commands';
import { IN_DOWN, IN_LEFT, IN_RIGHT, IN_LIGHT, IN_UP, toNumpad } from '../src/engine/core/input';
import type { CCommand, FighterState } from '../src/engine/sim/types';
import { CalendarClock, holidayWindows, nthWeekday } from '../src/engine/economy/calendar';
import { EconomyManager } from '../src/engine/economy/economy';
import { ProfileStore, migrateProfile } from '../src/engine/economy/profile';
import { HookRegistry } from '../src/engine/addons/hooks';
import { AddonLoader, orderByDependencies, validateManifest } from '../src/engine/addons/addonLoader';
import { satisfies } from '../src/engine/addons/semver';
import { BattleRoom } from '../src/engine/net/lobby';
import { SettingsManager } from '../src/engine/settings/settings';
import type { AddonListing } from '../shared/host-api';
import { fsFetch, loadRegistry, ROOT } from './helpers';

function fighter(): FighterState {
  return {
    facing: 1, buf: new Array(BUF_LEN).fill(5), bufHead: 0, prevInput: 0,
    chargeBack: 0, chargeDown: 0, chargeBackLast: 0, chargeBackAge: 255, chargeDownLast: 0, chargeDownAge: 255,
  } as unknown as FighterState;
}
function cmd(input: string): CCommand {
  const p = parseCommandInput(input);
  return { name: input, ...p, state: 100, priority: 0, requiresAwakening: false, chainOnly: false };
}

describe('input buffer & motions', () => {
  it('numpad conversion respects facing and SOCD', () => {
    expect(toNumpad(IN_RIGHT, 1)).toBe(6);
    expect(toNumpad(IN_RIGHT, -1)).toBe(4);
    expect(toNumpad(IN_DOWN | IN_RIGHT, 1)).toBe(3);
    expect(toNumpad(IN_LEFT | IN_RIGHT, 1)).toBe(5);
    expect(toNumpad(IN_UP | IN_DOWN, 1)).toBe(8);
  });

  it('recognizes quarter circles within the 15-frame window', () => {
    const f = fighter();
    for (const i of [IN_DOWN, IN_DOWN, IN_DOWN | IN_RIGHT, IN_RIGHT, IN_RIGHT | IN_LIGHT]) pushInput(f, i);
    expect(matchCommand(f, cmd('236L'))).toBeGreaterThanOrEqual(0);
    expect(matchCommand(f, cmd('623L'))).toBe(-1);
    const g = fighter();
    pushInput(g, IN_DOWN);
    for (let k = 0; k < 20; k++) pushInput(g, 0);
    pushInput(g, IN_DOWN | IN_RIGHT);
    pushInput(g, IN_RIGHT | IN_LIGHT);
    expect(matchCommand(g, cmd('236L'))).toBe(-1); // too slow
  });

  it('recognizes dragon punch, charge and double tap', () => {
    const f = fighter();
    for (const i of [IN_RIGHT, IN_DOWN, IN_DOWN | IN_RIGHT | IN_LIGHT]) pushInput(f, i);
    expect(matchCommand(f, cmd('623L'))).toBeGreaterThanOrEqual(0);

    const c = fighter();
    for (let k = 0; k < 40; k++) pushInput(c, IN_LEFT);
    pushInput(c, IN_RIGHT);
    pushInput(c, IN_RIGHT | IN_LIGHT);
    expect(matchCommand(c, cmd('[4]6L'))).toBeGreaterThanOrEqual(0);
    const short = fighter();
    for (let k = 0; k < 10; k++) pushInput(short, IN_LEFT);
    pushInput(short, IN_RIGHT | IN_LIGHT);
    expect(matchCommand(short, cmd('[4]6L'))).toBe(-1);

    const d = fighter();
    for (const i of [IN_RIGHT, 0, IN_RIGHT]) pushInput(d, i);
    expect(matchCommand(d, cmd('66'))).toBe(0);
  });
});

describe('holiday clock', () => {
  it('computes fixed, wrapping, rule-based and explicit windows', () => {
    const clock = new CalendarClock();
    const raw = JSON.parse(readFileSync(join(ROOT, 'public/assets/data/holidays.json'), 'utf8'));
    clock.setHolidays(raw.holidays);
    clock.setOverride('2026-12-02');
    expect(clock.activeEvents().map((w) => w.holiday.id)).toEqual(['hearths_warming']);
    clock.setOverride('2027-01-01');
    const ny = clock.activeEvents().find((w) => w.holiday.id === 'new_year')!;
    expect(ny.eventYear).toBe(2026); // started Dec 31 2026
    expect(nthWeekday(2026, 11, 4, 4).getDate()).toBe(26); // US Thanksgiving 2026
    clock.setOverride('2026-11-27');
    expect(clock.activeEvents().map((w) => w.holiday.id)).toContain('harvest');
    clock.setOverride('2027-02-08');
    expect(clock.activeEvents().map((w) => w.holiday.id)).toContain('lunar_new_year');
    expect(clock.currencyMultiplierPermille()).toBe(1500);
    expect(holidayWindows(raw.holidays[0], 2026).length).toBeGreaterThan(0);
  });
});

describe('economy', () => {
  it('earns, unlocks locked characters, claims gifts once', async () => {
    const reg = await loadRegistry();
    const store = new ProfileStore(null, 250);
    const eco = new EconomyManager(store, reg, new HookRegistry());
    eco.clock.setOverride('2026-06-15'); // no holiday
    expect(eco.isCharacterUnlocked('twilight')).toBe(true);
    expect(eco.isCharacterUnlocked('derpy')).toBe(false);
    expect(eco.unlockCharacter('derpy')).toEqual({ ok: false, reason: 'funds' });
    const { total } = eco.awardMatch({ mode: 'versus', won: true, vsCpu: true, playerCharacter: 'twilight', perfectRounds: 1, maxCombo: 14, finishedWithAwakening: false, awakenings: 0, transitions: 0 });
    expect(total).toBe(40 + 80 + 50 + 20 + 150);
    eco.earn(1000, 'test');
    const funds = eco.balance;
    expect(eco.unlockCharacter('derpy')).toEqual({ ok: true });
    expect(eco.balance).toBe(funds - 1000);
    expect(eco.isCharacterUnlocked('derpy')).toBe(true);
    expect(store.profile.achievements['first_blood']).toBeDefined();

    eco.clock.setOverride('2026-12-10'); // Hearth's Warming
    const w = eco.activeEvents()[0]!;
    const gift = w.holiday.gifts.find((g) => g.giftId === 'hw_stocking')!;
    expect(eco.claimGift(w, gift)).not.toBeNull();
    expect(eco.claimGift(w, gift)).toBeNull();
    expect(w.holiday.gifts.some((g) => g.giftId === 'hw_derpy' && g.id === 'derpy')).toBe(true);
    const before = eco.balance;
    expect(eco.earn(100, 'test')).toBe(150); // 1.5x holiday
    expect(eco.balance).toBe(before + 150);
  });

  it('migrates partial/corrupt profiles', () => {
    const p = migrateProfile({ currency: -5, unlockedCharacters: ['a', 3] }, 250);
    expect(p.currency).toBe(0);
    expect(p.unlockedCharacters).toEqual(['a']);
    expect(p.story.completed).toEqual([]);
  });
});

describe('addons', () => {
  it('semver ranges', () => {
    expect(satisfies('0.1.0', '>=0.1.0 <1.0.0')).toBe(true);
    expect(satisfies('1.2.0', '^1.0.0')).toBe(true);
    expect(satisfies('2.0.0', '^1.0.0')).toBe(false);
    expect(satisfies('1.2.9', '~1.2.0')).toBe(true);
    expect(satisfies('0.5.0', '>=1.0.0 || <0.6.0')).toBe(true);
  });

  it('validates manifests and orders dependencies', () => {
    expect(validateManifest({}, '0.1.0').length).toBeGreaterThan(0);
    expect(validateManifest({ schema: 'mlb.addon/1', id: 'ok-pack', name: 'Ok', version: '1.0.0', engine: '>=2.0.0', contributes: {} }, '0.1.0'))
      .toContain('requires engine >=2.0.0 but this is 0.1.0');
    const mk = (id: string, deps: Record<string, string> = {}) => ({ schema: 'mlb.addon/1', id, name: id, version: '1.0.0', engine: '*', dependencies: deps, contributes: {} }) as never;
    const manifests = new Map([['b', mk('b', { a: '^1.0.0' })], ['a', mk('a')], ['c', mk('c', { missing: '*' })], ['x', mk('x', { y: '*' })], ['y', mk('y', { x: '*' })]]);
    const records = new Map([...manifests.keys()].map((k) => [k, { errors: [] as string[] } as never]));
    const order = orderByDependencies(manifests, records);
    expect(order.indexOf('a')).toBeLessThan(order.indexOf('b'));
    expect(order).not.toContain('c');
    expect(order).not.toContain('x');
  });

  it('loads the sample addon pack and supplements registries', async () => {
    const reg = await loadRegistry();
    const hooks = new HookRegistry();
    const base = join(ROOT, 'public/addons-sample');
    const listings: AddonListing[] = readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => ({
      folder: d.name,
      manifest: JSON.parse(readFileSync(join(base, d.name, 'addon.json'), 'utf8')),
      manifestError: null,
      baseUrl: `addons-sample/${d.name}/`,
    }));
    listings.push({ folder: 'broken', manifest: null, manifestError: 'Missing addon.json', baseUrl: 'x/' });
    const loader = new AddonLoader(reg, hooks, fsFetch, async (url) => import(join(ROOT, 'public', url)), () => {});
    const records = await loader.loadAll(listings, new Set());
    const frost = records.find((r) => r.id === 'winter-frost-pack')!;
    expect(frost.errors).toEqual([]);
    expect(frost.status).toBe('loaded');
    expect(reg.characters.has('frostbite')).toBe(true);
    expect(reg.characters.get('frostbite')!.name).toBe('Frostbite');
    expect(reg.characters.get('fluttershy')!.palettes.some((p) => p.id === 'frost')).toBe(true);
    expect(reg.atlases.get('winterpack')?.origin).toBe('winter-frost-pack');
    expect(reg.stages.has('frozen_north')).toBe(true);
    expect(frost.contributed.atlases).toEqual(['winterpack']);
    expect(reg.matchups.groups.has('frost')).toBe(true);
    expect(reg.matchups.resolve(['dragon'], ['frost'], false).damage).toBe(1080);
    expect(reg.matchups.resolve(['dragon'], ['frost'], true).damage).toBe(1000);
    expect(reg.holidays.has('frost_solstice')).toBe(true);
    expect(hooks.count('sim.modifyDamage')).toBe(1);
    expect(hooks.simFingerprint()).toBe('winter-frost-pack');
    expect(records.find((r) => r.folder === 'broken')!.status).toBe('error');
    expect(records.find((r) => r.id === 'g1-pack')!.status).toBe('loaded');
    expect(reg.characters.has('firefly')).toBe(true);
    const disabled = new AddonLoader(await loadRegistry(), new HookRegistry(), fsFetch, async () => ({}), () => {});
    expect((await disabled.loadAll(listings, new Set(['winter-frost-pack']))).find((r) => r.id === 'winter-frost-pack')!.status).toBe('disabled');
  });
});

describe('8-player battle rooms', () => {
  it('fills the ring, queues and rotates by rule', () => {
    const room = new BattleRoom({ code: 'ABC123', name: 'r', password: 'pw', visibility: 'public', maxPlayers: 8, ringSize: 2, ringRules: 'ffa', rotation: 'winnerStays', stage: 'ponyville', roundsToWin: 2, roundSeconds: 99, competitive: false, winCap: 2, spectatorDelayFrames: 6 }, 'p1');
    expect(room.join('p1', 'One', 'pw').ok).toBe(true);
    expect(room.join('p2', 'Two', 'bad').ok).toBe(false);
    for (const id of ['p2', 'p3', 'p4']) room.join(id, id, 'pw');
    room.join('spec', 'Watcher', 'pw', false);
    expect(room.active).toEqual(['p1', 'p2']);
    expect(room.queue).toEqual(['p3', 'p4']);
    expect(room.get('spec')!.role).toBe('spectator');
    for (const id of room.active) {
      room.select(id, 'twilight', 'default');
      room.setReady(id, true);
    }
    expect(room.start()).toEqual(['p1', 'p2']);
    room.finishMatch(['p1']);
    expect(room.active).toEqual(['p1', 'p3']);
    expect(room.queue).toEqual(['p4', 'p2']);
    room.matchInProgress = true;
    room.finishMatch(['p1']); // second win hits the cap of 2 -> champion rotates out
    expect(room.active).toEqual(['p4', 'p2']);
    expect(room.rollbackPeers()).toEqual(['p4', 'p2']);
    expect(room.spectators()).toContain('spec');
    room.settings.rotation = 'loserStays';
    room.matchInProgress = true;
    room.finishMatch(['p4']);
    expect(room.active[0]).toBe('p2');
    for (let i = 0; i < 6; i++) room.join(`x${i}`, 'x', 'pw');
    expect(room.members.length).toBe(8);
  });
});

describe('settings', () => {
  it('applies presets and detects custom changes', async () => {
    const presets = await fsFetch('assets/data/settings_presets.json') as never;
    const s = new SettingsManager(null, presets);
    await s.load();
    expect(s.settings.graphics.preset).toBe('balanced');
    s.applyPreset('potato');
    expect(s.settings.graphics.particleDensity).toBe('off');
    expect(s.detectPreset()).toBe('potato');
    s.set('graphics', 'particleDensity', '50');
    expect(s.settings.graphics.preset).toBe('custom');
    s.applyPreset('laptop');
    expect(s.settings.graphics.preset).toBe('laptop');
  });
});
