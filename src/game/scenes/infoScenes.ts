/**
 * Add-ons manager, Events & Gifts calendar, Achievements and Replay browser.
 */
import type { TrackId } from '../../engine/audio/audioManager';
import type { HolidayWindow } from '../../engine/economy/calendar';
import type { MatchRequest } from '../../engine/modes/gameModeController';
import type { ReplayFile } from '../../engine/net/replay';
import { drawText, wrapText } from '../../engine/render/font';
import { VH, VW } from '../../engine/render/screen';
import type { App, Scene } from '../app';
import { backdrop, bar, hint, MenuList, panel, title, UI, type MenuItem } from '../ui/widgets';
import { MatchScene } from './matchScene';
import { developerMode } from '../../engine/debug/devMode';

abstract class ListScreen implements Scene {
  music: TrackId = 'menu';
  protected list: MenuList;

  constructor(protected readonly app: App, x = 10, w = 170, rows = 14) {
    this.list = new MenuList([], x, 40, w, rows, app.menuSounds);
  }

  protected abstract heading(): [string, string?];
  protected abstract side(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void;
  protected footer(): string {
    return 'Confirm: select   Esc: back';
  }

  update(): void {
    for (const { action } of this.app.actions) {
      if (this.list.handle(action)) continue;
      if (action === 'back') {
        this.app.sfx('ui_back');
        this.app.pop();
        return;
      }
    }
    this.list.pointer(this.app.input.pointer);
    if (this.app.input.pointer.rightClicked) this.app.pop();
  }

  draw(g: CanvasRenderingContext2D): void {
    backdrop(g, this.app.time);
    const [t, s] = this.heading();
    title(g, t, s);
    const l = this.list;
    panel(g, l.x - 4, l.y - 4, l.w + 10, l.rows * l.rowH + 8);
    l.draw(g, this.app.time);
    const sx = l.x + l.w + 12;
    panel(g, sx, l.y - 4, VW - sx - 6, l.rows * l.rowH + 8);
    this.side(g, sx + 5, l.y, VW - sx - 16, l.rows * l.rowH);
    hint(g, this.footer());
  }
}

// ------------------------------------------------------------- add-ons

export class AddonsScene extends ListScreen {
  private dirty = false;

  constructor(app: App) {
    super(app);
    this.rebuild();
  }

  protected heading(): [string, string] {
    return ['ADD-ONS', `${this.app.svc.addons.length} found in your add-ons folder`];
  }

  private rebuild(): void {
    const prof = this.app.svc.economy.profile;
    const items: MenuItem[] = this.app.svc.addons.map((r) => ({
      label: r.name,
      color: r.status === 'error' ? UI.bad : r.status === 'disabled' ? UI.dim : r.status === 'partial' ? UI.accent : UI.text,
      value: () => (prof.addons.disabled.includes(r.id) ? 'OFF' : r.status === 'error' ? 'ERROR' : 'ON'),
      onConfirm: () => {
        const d = prof.addons.disabled;
        const i = d.indexOf(r.id);
        if (i >= 0) d.splice(i, 1);
        else d.push(r.id);
        this.app.svc.profile.save();
        this.dirty = true;
      },
    }));
    items.push({ label: 'Open Add-ons Folder', onConfirm: () => void this.app.svc.host.openFolder('addons') });
    items.push({ label: 'Reload Game (apply changes)', onConfirm: () => location.reload(), color: UI.info });
    this.list.setItems(items);
  }

  protected override footer(): string {
    return this.dirty ? 'Changes apply after "Reload Game"' : 'Confirm: enable/disable   Esc: back';
  }

  protected side(g: CanvasRenderingContext2D, x: number, y: number, w: number): void {
    const r = this.app.svc.addons[this.list.index];
    if (!r) {
      const lines = [
        'Drop add-on folders (each with an addon.json) into the add-ons folder:',
        this.app.svc.paths.addons,
        'Add-ons can add fighters, stages, palettes, matchups, achievements, holidays, ladders, story chapters and hook scripts. See docs/ADDONS.md.',
      ];
      let yy = y;
      for (const p of lines) for (const l of wrapText(p, w)) (drawText(g, l, x, yy, { color: UI.dim }), (yy += 8));
      return;
    }
    let yy = y;
    const line = (t: string, c: string = UI.text) => {
      for (const l of wrapText(t, w)) {
        if (yy > VH - 30) return;
        drawText(g, l, x, yy, { color: c });
        yy += 8;
      }
    };
    line(`${r.name} v${r.version}`, UI.accent);
    line(`by ${r.author || 'unknown'}  [${r.id}]`, UI.dim);
    line(r.description || '', UI.text);
    yy += 2;
    const c = r.contributed;
    line(`Fighters: ${c.characters.join(', ') || '-'}`, UI.info);
    line(`Stages: ${c.stages.join(', ') || '-'}`, UI.info);
    line(`Palettes ${c.palettes.length}, achievements ${c.achievements}, holidays ${c.holidays}, ladders ${c.ladders}, chapters ${c.chapters}, matchup edits ${c.matchups}, hooks ${c.hooks}`, UI.info);
    for (const e of r.errors) line(`! ${e}`, UI.bad);
    for (const e of r.warnings) line(`~ ${e}`, UI.accent);
  }
}

// ------------------------------------------------------ events & gifts

export class EventsScene extends ListScreen {
  constructor(app: App) {
    super(app, 10, 200);
    this.rebuild();
  }

  resume(): void {
    this.rebuild();
  }

  protected heading(): [string, string] {
    const c = this.app.svc.economy.clock;
    return ['EVENTS & GIFTS', `Today: ${c.todayKey()}${c.overridden ? ' (forced date)' : ''}`];
  }

  private rebuild(): void {
    const eco = this.app.svc.economy;
    const items: MenuItem[] = [];
    const active = eco.activeEvents();
    if (!active.length) items.push({ label: 'No events running right now', header: true, color: UI.dim });
    for (const w of active) {
      items.push({ label: w.holiday.name.toUpperCase(), header: true, color: w.holiday.banner.color });
      for (const gift of w.holiday.gifts) {
        items.push({
          label: gift.name,
          value: () => (eco.isGiftClaimed(w, gift) ? 'CLAIMED' : 'CLAIM!'),
          color: eco.isGiftClaimed(w, gift) ? UI.dim : UI.good,
          disabled: () => eco.isGiftClaimed(w, gift),
          onConfirm: () => {
            if (eco.claimGift(w, gift)) this.rebuild();
          },
        });
      }
    }
    if (developerMode()) this.testingItems(items);
    this.list.setItems(items);
  }

  private testingItems(items: MenuItem[]): void {
    const eco = this.app.svc.economy;
    items.push({ label: 'TESTING', header: true });
    items.push({
      label: 'Force Next Holiday Date',
      onConfirm: () => {
        const dates = eco.clock.debugDates();
        const cur = this.app.svc.settings.settings.debug.dateOverride;
        const i = dates.findIndex((d) => d.date === cur);
        const next = dates[(i + 1) % Math.max(1, dates.length)];
        if (next) this.app.svc.settings.set('debug', 'dateOverride', next.date);
        this.rebuild();
      },
      help: 'Debug: jumps the in-game calendar to each holiday in turn (also F1 > F8).',
    });
    items.push({
      label: 'Use Real Clock',
      onConfirm: () => {
        this.app.svc.settings.set('debug', 'dateOverride', null);
        this.rebuild();
      },
    });
  }

  private windowAt(): HolidayWindow | null {
    const eco = this.app.svc.economy;
    let idx = -1;
    for (let i = 0; i <= this.list.index; i++) if (this.list.items[i]?.header) idx++;
    return eco.activeEvents()[idx] ?? null;
  }

  protected side(g: CanvasRenderingContext2D, x: number, y: number, w: number): void {
    const eco = this.app.svc.economy;
    const win = this.windowAt();
    let yy = y;
    const line = (t: string, c: string = UI.text) => {
      for (const l of wrapText(t, w)) {
        drawText(g, l, x, yy, { color: c });
        yy += 8;
      }
    };
    if (win) {
      const h = win.holiday;
      line(h.name, h.banner.color);
      line(h.banner.text, UI.text);
      line(`${win.start.toDateString()} - ${win.end.toDateString()}`, UI.dim);
      const m = h.modifiers?.currencyMultiplier;
      if (m && m !== 1) line(`${eco.currencyName} x${m} on all matches!`, UI.good);
      if (h.modifiers?.snow) line('Snowfall in every arena', UI.info);
      yy += 4;
    }
    const next = eco.clock.nextEvent();
    if (next) {
      const days = Math.ceil((next.start.getTime() - eco.clock.now().getTime()) / 86400000);
      line(`Next: ${next.holiday.name} in ${days} day${days === 1 ? '' : 's'}`, UI.accent);
    }
    line(`Balance: ${eco.balance} ${eco.currencyName}`, '#ffe066');
    line(`Multiplier now: x${(eco.clock.currencyMultiplierPermille() / 1000).toFixed(2)}`, UI.dim);
  }
}

// --------------------------------------------------------- achievements

export class AchievementsScene extends ListScreen {
  constructor(app: App) {
    super(app, 10, 200);
    const list = app.svc.economy.achievementList();
    const groups = new Map<string, typeof list>();
    for (const a of list) groups.set(a.category ?? 'General', [...(groups.get(a.category ?? 'General') ?? []), a]);
    const items: MenuItem[] = [];
    for (const [cat, as] of groups) {
      items.push({ label: cat.toUpperCase(), header: true });
      for (const a of as) {
        const hidden = a.hidden && !a.unlocked;
        items.push({
          label: hidden ? '???' : a.name,
          color: a.unlocked ? UI.good : UI.text,
          value: () => (a.unlocked ? 'DONE' : `${a.progress}/${a.goal}`),
          slider: () => a.progress / Math.max(1, a.goal),
          help: hidden ? 'Hidden achievement' : a.description,
        });
      }
    }
    this.list.setItems(items);
  }

  protected heading(): [string, string] {
    const list = this.app.svc.economy.achievementList();
    return ['ACHIEVEMENTS', `${list.filter((a) => a.unlocked).length} / ${list.length} unlocked`];
  }

  protected side(g: CanvasRenderingContext2D, x: number, y: number, w: number): void {
    const a = this.app.svc.economy.achievementList();
    const i = this.list.index;
    // Map the list index back to the achievement (skip headers).
    const flat: Array<(typeof a)[number] | null> = [];
    const groups = new Map<string, typeof a>();
    for (const x of a) groups.set(x.category ?? 'General', [...(groups.get(x.category ?? 'General') ?? []), x]);
    for (const [, as] of groups) {
      flat.push(null);
      flat.push(...as);
    }
    const cur = flat[i];
    if (!cur) return;
    const hidden = cur.hidden && !cur.unlocked;
    let yy = y;
    drawText(g, hidden ? '???' : cur.name, x, yy, { color: cur.unlocked ? UI.good : UI.accent });
    yy += 10;
    for (const l of wrapText(hidden ? 'Keep playing to discover this one.' : cur.description, w)) {
      drawText(g, l, x, yy, { color: UI.text });
      yy += 8;
    }
    yy += 4;
    bar(g, x, yy, w - 4, 5, cur.progress / Math.max(1, cur.goal), cur.unlocked ? UI.good : UI.info);
    yy += 10;
    if (cur.reward) drawText(g, `Reward: ${cur.reward.type} ${cur.reward.amount ?? cur.reward.id ?? ''}`, x, yy, { color: '#ffe066' });
  }
}

// --------------------------------------------------------------- replays

/** "20261203-142233_a-vs-b_partial.json" -> "12/03 14:22 A VS B *". */
export function replayLabel(f: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\d{2}_(.*?)(_partial)?\.json$/.exec(f);
  if (!m) return f.replace(/\.json$/, '').slice(0, 34);
  const who = m[6]!.split('-vs-').map((id) => id.split(/[-_]/)[0]).join(' v ');
  return `${m[2]}/${m[3]} ${m[4]}:${m[5]} ${who}${m[7] ? ' *' : ''}`.slice(0, 34);
}

function teamLine(names: string[], teams: readonly number[]): string {
  const by = new Map<number, string[]>();
  names.forEach((n, i) => by.set(teams[i] ?? i, [...(by.get(teams[i] ?? i) ?? []), n]));
  return [...by.values()].map((t) => t.join(' & ')).join(' vs ');
}

export class ReplaysScene extends ListScreen {
  private files: string[] = [];
  private cache = new Map<string, ReplayFile | null>();

  constructor(app: App) {
    super(app, 10, 220);
    void this.load();
  }

  protected heading(): [string, string] {
    return ['REPLAYS', 'Matches, online games and spectated matches'];
  }

  protected override footer(): string {
    return 'Confirm: watch   Esc: back   (seek inside with </> Q/E)';
  }

  private async load(): Promise<void> {
    const host = this.app.svc.host;
    this.files = (await host.listUserFiles('replays')).filter((f) => f.endsWith('.json')).sort().reverse().slice(0, 50);
    const items: MenuItem[] = this.files.map((f) => ({ label: replayLabel(f), onConfirm: () => void this.play(f) }));
    if (!items.length) items.push({ label: 'No replays yet - finish a match!', header: true, color: UI.dim });
    items.push({ label: 'Open Replays Folder', onConfirm: () => void host.openFolder('replays') });
    this.list.setItems(items);
    for (const f of this.files.slice(0, 14)) void this.meta(f);
  }

  private async meta(f: string): Promise<ReplayFile | null> {
    if (this.cache.has(f)) return this.cache.get(f)!;
    const raw = (await this.app.svc.host.readUserJson(`replays/${f}`)) as ReplayFile | null;
    const ok = raw && raw.schema === 'mlb.replay/1' ? raw : null;
    this.cache.set(f, ok);
    return ok;
  }

  private async play(f: string): Promise<void> {
    const r = await this.meta(f);
    const svc = this.app.svc;
    if (!r) {
      this.app.toast({ kind: 'error', title: 'Invalid replay file' });
      return;
    }
    const missing = r.meta.characters.filter((c) => !svc.registry.characters.has(c));
    if (missing.length || !svc.registry.stages.has(r.meta.stage)) {
      this.app.toast({ kind: 'error', title: 'Replay needs missing content', detail: missing.join(', ') || r.meta.stage });
      return;
    }
    if (r.meta.simAddons !== svc.hooks.simFingerprint()) {
      this.app.toast({ kind: 'error', title: 'Add-on mismatch', detail: `Needs: ${r.meta.simAddons || 'no sim add-ons'}` });
    }
    const c = r.meta.config;
    const req: MatchRequest = {
      mode: 'versus',
      setup: {
        characters: r.meta.characters,
        palettes: r.meta.palettes,
        stage: r.meta.stage,
        seed: c.seed,
        roundsToWin: c.roundsToWin,
        roundSeconds: c.roundSeconds,
        competitive: c.competitive,
        teams: c.teams,
        introFrames: c.introFrames,
        rules: c.rules,
        controls: c.controls,
      },
      sources: r.inputs.map(() => ({ kind: 'cpu', difficulty: 1 })),
      label: 'REPLAY',
      modifiers: r.meta.modifiers,
    };
    const scene: MatchScene = new MatchScene(
      this.app,
      req,
      {
        onFinished: () => undefined,
        onQuit: () => {
          if (this.app.contains(scene)) {
            this.app.popTo((s) => s === scene);
            this.app.pop();
          }
        },
      },
      r,
    );
    this.app.push(scene);
  }

  protected side(g: CanvasRenderingContext2D, x: number, y: number, w: number): void {
    const f = this.files[this.list.index];
    if (!f) return;
    const r = this.cache.get(f);
    if (r === undefined) {
      void this.meta(f);
      drawText(g, 'Loading...', x, y, { color: UI.dim });
      return;
    }
    if (!r) {
      drawText(g, 'Unreadable replay', x, y, { color: UI.bad });
      return;
    }
    const reg = this.app.svc.registry;
    const c = r.meta.config;
    const names = r.meta.characters.map((id) => reg.characters.get(id)?.name ?? id);
    const rules = c.rules ?? 'versus';
    const secs = Math.round(r.frames / 60);
    const vs = rules === 'teams' || rules === 'tag' ? teamLine(names, c.teams) : names.join(' vs ');
    const lines: Array<[string, string]> = [
      [vs, UI.accent],
      [`Stage: ${reg.stages.get(r.meta.stage)?.name ?? r.meta.stage}`, UI.text],
      [`Mode: ${r.meta.mode}`, UI.text],
      [`Rules: ${rules.toUpperCase()}  FT${c.roundsToWin}`, UI.text],
      [`Length ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} (${r.frames} frames)`, UI.text],
      [`Engine ${r.engineVersion}`, UI.dim],
      [`Checksum ${r.finalChecksum}`, UI.dim],
      [new Date(r.createdAt).toLocaleString(), UI.dim],
    ];
    if (f.includes('_partial')) lines.push(['Partial: match was cut short', UI.bad]);
    if (r.meta.simAddons) lines.push([`Sim add-ons: ${r.meta.simAddons}`, UI.info]);
    let yy = y;
    for (const [t, c] of lines) for (const l of wrapText(t, w)) (drawText(g, l, x, yy, { color: c }), (yy += 9));
  }
}
