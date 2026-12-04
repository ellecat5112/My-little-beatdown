/**
 * Categorized Character Select Screen.
 *
 *  - Tabs per primary group (All / Fire / Water / ... / Add-ons), color-coded
 *    group headers and card borders.
 *  - Locked fighters show a silhouette, lock and price; confirm offers a
 *    quick-unlock with the player's currency (sandbox mode skips this).
 *  - Animated previews (idle + move showcase), radar stat bars, Awakening
 *    preview (aux2), palette selector with locked palettes, Strong/Weak-vs
 *    indicators, live type-advantage multiplier between the two picks,
 *    Competitive/Neutral toggle (Tab / pad Select), lock-in flash + zoom.
 *  - Two local players drive their own cursors with their own bindings;
 *    otherwise one controller picks each slot in turn (vs CPU, training).
 */
import type { TrackId } from '../../engine/audio/audioManager';
import type { MenuAction } from '../../engine/input/inputManager';
import { drawText, textWidth, wrapText } from '../../engine/render/font';
import { VH, VW } from '../../engine/render/screen';
import type { CompiledCharacter } from '../../engine/sim/types';
import type { App, Scene } from '../app';
import { PlayerMenuReader } from '../ui/playerMenuReader';
import { LINES, nameDictionary } from '../announcer';
import { backdrop, bar, drawTabs, lockIcon, panel, UI } from '../ui/widgets';

export interface PickResult {
  characters: string[];
  palettes: string[];
}

export interface CssOptions {
  /** Number of slots to fill (1 for arcade, 2 otherwise). */
  slots: number;
  /** For each slot, which player controls the cursor (0 / 1). */
  controllers: number[];
  /** Pick simultaneously (two local players) or slot by slot. */
  simultaneous: boolean;
  slotLabels: string[];
  modeLabel: string;
  onDone(result: PickResult): void;
  onCancel(): void;
}

type Phase = 'char' | 'palette' | 'confirmUnlock' | 'locked';

interface Picker {
  slot: number;
  controller: number;
  cursor: number;
  phase: Phase;
  palette: number;
  /** Unlock prompt target: 'char' or palette index. */
  unlockTarget: 'char' | number;
  lockAnim: number;
  awakenPreview: boolean;
  preview: AnimPreview;
  color: string;
}

interface Cell {
  kind: 'char' | 'random';
  c: CompiledCharacter | null;
  x: number;
  y: number;
  row: number;
}

/** Cell sizes tried largest first; the grid scrolls if even the smallest does not fit. */
const CELL_SIZES: Array<[number, number]> = [[32, 3], [24, 2], [20, 2]];
const GRID_X = 124;
const GRID_W = 136;
const GRID_Y = 44;
/** Bottom of the grid area (the matchup line starts below it). */
const GRID_BOTTOM = VH - 36;
const PLAYER_COLORS = ['#ff5a5a', '#4ab0ff', '#7ee06a', '#ffcc33'];
const RADAR: Array<[keyof CompiledCharacter['radar'], string]> = [
  ['power', 'POW'],
  ['speed', 'SPD'],
  ['range', 'RNG'],
  ['defense', 'DEF'],
  ['technique', 'TEC'],
];

/** Plays a character's animations for previews (presentation only). */
class AnimPreview {
  private c: CompiledCharacter | null = null;
  private anim = 0;
  private tick = 0;
  private hold = 0;
  private showcase: number[] = [];
  private step = 0;

  set(c: CompiledCharacter | null): void {
    if (c === this.c) return;
    this.c = c;
    this.tick = 0;
    this.step = 0;
    this.hold = 0;
    if (!c) return;
    const idle = c.animIndex['idle'] ?? 0;
    const moves = c.states.filter((s) => s.kind >= 2 && s.kind <= 3).map((s) => s.anim);
    const win = c.animIndex['win'];
    this.showcase = [idle, moves[0] ?? idle, idle, moves[1] ?? moves[0] ?? idle, idle];
    if (win !== undefined) this.showcase.push(win);
    this.anim = idle;
  }

  update(): void {
    if (!this.c) return;
    this.tick++;
    const a = this.c.anims[this.anim]!;
    const len = Math.max(1, a.length);
    const limit = a.loop ? 120 : len + 20;
    if (++this.hold >= limit) {
      this.hold = 0;
      this.tick = 0;
      this.step = (this.step + 1) % this.showcase.length;
      this.anim = this.showcase[this.step]!;
    }
  }

  frame(): { sprite: string; pivotSet: boolean; pivotX: number; pivotY: number } | null {
    if (!this.c) return null;
    const a = this.c.anims[this.anim]!;
    let t = a.loop ? this.tick % Math.max(1, a.length) : Math.min(this.tick, a.length - 1);
    for (const f of a.frames) {
      if (t < f.ticks) return f;
      t -= f.ticks;
    }
    return a.frames[a.frames.length - 1] ?? null;
  }
}

export class CharacterSelectScene implements Scene {
  music: TrackId = 'select';
  private tab = 0;
  private tabs: Array<{ id: string; label: string; color: string }> = [];
  private cells: Cell[] = [];
  /** Current cell size and gap (shrinks for big rosters). */
  private cs = 32;
  private gap = 3;
  /** Vertical scroll of the grid in px (big rosters). */
  private scroll = 0;
  private focus = 0;
  private lastCursor: number[] = [];
  private headers: Array<{ label: string; color: string; y: number }> = [];
  private pickers: Picker[] = [];
  private readers = [new PlayerMenuReader(), new PlayerMenuReader()];
  private doneTimer = -1;
  private flash = 0;
  private tabRects: Array<[number, number]> = [];
  private sparks: Array<{ x: number; y: number; vx: number; vy: number; life: number; color: string }> = [];

  enter(): void {
    const lines = LINES.select;
    this.app.audio.say(lines[Math.floor(Math.random() * lines.length)]!);
  }

  constructor(private readonly app: App, private readonly opts: CssOptions) {
    const reg = app.svc.registry;
    const groups = reg.matchups.groups;
    const primaries = new Set<string>();
    let hasAddon = false;
    for (const c of reg.characterList()) {
      if (c.groups[0]) primaries.add(c.groups[0]);
      if (c.origin) hasAddon = true;
    }
    this.tabs.push({ id: '*', label: 'ALL', color: '#ffffff' });
    for (const id of primaries) {
      const g = groups.get(id);
      this.tabs.push({ id, label: (g?.name ?? id).toUpperCase(), color: g?.color ?? '#cccccc' });
    }
    if (hasAddon) this.tabs.push({ id: '@addons', label: 'ADD-ONS', color: '#ff8ad8' });
    for (let s = 0; s < opts.slots; s++) {
      this.pickers.push({
        slot: s,
        controller: opts.controllers[s] ?? 0,
        cursor: 0,
        phase: 'char',
        palette: 0,
        unlockTarget: 'char',
        lockAnim: 0,
        awakenPreview: false,
        preview: new AnimPreview(),
        color: PLAYER_COLORS[s] ?? '#fff',
      });
    }
    this.buildGrid();
    // Spread initial cursors.
    const chars = this.cells.filter((c) => c.kind === 'char');
    this.pickers.forEach((p, i) => (p.cursor = this.cells.indexOf(chars[Math.min(i, chars.length - 1)]!)));
    this.readers[0]!.prime(app.input.sample(0));
    this.readers[1]!.prime(app.input.sample(1));
  }

  private groupColor(id: string | undefined): string {
    return (id && this.app.svc.registry.matchups.groups.get(id)?.color) || '#9a90c0';
  }

  private buildGrid(): void {
    const reg = this.app.svc.registry;
    const tab = this.tabs[this.tab]!;
    let list = reg.characterList();
    if (tab.id === '@addons') list = list.filter((c) => c.origin);
    else if (tab.id !== '*') list = list.filter((c) => c.groups[0] === tab.id);
    // ALL tab: one flowing grid sorted by group (colors = tab legend).
    // Group tabs: a colored header, then that group's fighters.
    const order = this.tabs.map((t) => t.id);
    list.sort((a, b) => order.indexOf(a.groups[0] ?? '') - order.indexOf(b.groups[0] ?? ''));
    this.cells = [];
    this.headers = [];
    const top = GRID_Y + (tab.id !== '*' ? 9 : 0);
    const fits = ([cs, gap]: [number, number]) => {
      const per = Math.floor((GRID_W + gap) / (cs + gap));
      const rows = Math.ceil(list.length / per);
      return top + rows * (cs + gap) + 2 + 14 <= GRID_BOTTOM;
    };
    [this.cs, this.gap] = CELL_SIZES.find(fits) ?? CELL_SIZES[CELL_SIZES.length - 1]!;
    const CELL = this.cs;
    const GAP = this.gap;
    const perRow = Math.floor((GRID_W + GAP) / (CELL + GAP));
    let y = GRID_Y;
    if (tab.id !== '*') {
      this.headers.push({ label: tab.label, color: tab.color, y });
      y += 9;
    }
    let row = 0;
    list.forEach((c, i) => {
      if (i > 0 && i % perRow === 0) {
        y += CELL + GAP;
        row++;
      }
      this.cells.push({ kind: 'char', c, x: GRID_X + (i % perRow) * (CELL + GAP), y, row });
    });
    if (list.length) {
      y += CELL + GAP + 2;
      row++;
    }
    this.cells.push({ kind: 'random', c: null, x: GRID_X, y, row });
    for (const p of this.pickers) p.cursor = Math.min(p.cursor, this.cells.length - 1);
    this.scroll = 0;
  }

  /** Keeps every picker's cursor inside the visible part of a scrolling grid. */
  private followCursors(): void {
    const last = this.cells[this.cells.length - 1];
    if (!last) return;
    const maxScroll = Math.max(0, last.y + 14 + 2 - GRID_BOTTOM);
    // Follow the cursor that moved last (two cursors can be far apart).
    this.pickers.forEach((p, i) => {
      if (this.lastCursor[i] !== p.cursor) this.focus = i;
      this.lastCursor[i] = p.cursor;
    });
    const p = this.pickers[this.focus];
    if (p) {
      const c = this.cells[p.cursor];
      if (!c) return;
      const h = c.kind === 'random' ? 14 : this.cs;
      const head = c.row === 0 ? c.y - GRID_Y : 0;
      if (c.y - head - this.scroll < GRID_Y) this.scroll = c.y - head - GRID_Y;
      if (c.y + h + 2 - this.scroll > GRID_BOTTOM) this.scroll = c.y + h + 2 - GRID_BOTTOM;
    }
    this.scroll = Math.max(0, Math.min(maxScroll, this.scroll));
  }

  private cellChar(p: Picker): CompiledCharacter | null {
    return this.cells[p.cursor]?.c ?? null;
  }

  private activePickers(): Picker[] {
    if (this.opts.simultaneous) return this.pickers.filter((p) => p.phase !== 'locked');
    const p = this.pickers.find((x) => x.phase !== 'locked');
    return p ? [p] : [];
  }

  private moveCursor(p: Picker, a: MenuAction): void {
    const cur = this.cells[p.cursor]!;
    let best = p.cursor;
    if (a === 'left' || a === 'right') {
      best = (p.cursor + (a === 'left' ? -1 : 1) + this.cells.length) % this.cells.length;
    } else {
      const targetRow = cur.row + (a === 'up' ? -1 : 1);
      const rows = this.cells.map((c) => c.row);
      const maxRow = Math.max(...rows);
      const r = targetRow < 0 ? maxRow : targetRow > maxRow ? 0 : targetRow;
      let bestD = Infinity;
      this.cells.forEach((c, i) => {
        if (c.row !== r) return;
        const d = Math.abs(c.x - cur.x);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
    }
    if (best !== p.cursor) {
      p.cursor = best;
      p.awakenPreview = false;
      this.app.sfx('ui_move');
    }
  }

  private randomChar(): number {
    const eco = this.app.svc.economy;
    const opts = this.cells.map((c, i) => [c, i] as const).filter(([c]) => c.c && eco.isCharacterUnlocked(c.c.id));
    if (!opts.length) return 0;
    return opts[Math.floor(Math.random() * opts.length)]![1];
  }

  private handle(p: Picker, a: MenuAction): void {
    const eco = this.app.svc.economy;
    const c = this.cellChar(p);
    switch (p.phase) {
      case 'char':
        if (a === 'up' || a === 'down' || a === 'left' || a === 'right') this.moveCursor(p, a);
        else if (a === 'tabL' || a === 'tabR') this.switchTab(a === 'tabL' ? -1 : 1);
        else if (a === 'aux2') {
          if (c?.awakening) {
            p.awakenPreview = !p.awakenPreview;
            this.app.sfx(p.awakenPreview ? 'awakening' : 'ui_back');
          }
        } else if (a === 'aux') {
          p.cursor = this.randomChar();
          this.app.sfx('ui_select');
          this.enterPalette(p);
        } else if (a === 'confirm' || a === 'start') {
          const cell = this.cells[p.cursor]!;
          if (cell.kind === 'random') {
            p.cursor = this.randomChar();
            this.app.sfx('ui_select');
            this.enterPalette(p);
          } else if (c && !eco.isCharacterUnlocked(c.id) && c.giftOnly) {
            const from = eco.giftHolidayFor(c.id);
            this.app.toast({ kind: 'info', title: 'Holiday gift only', detail: from ? `Log in during ${from}` : 'Comes with a holiday event' });
            this.app.sfx('ui_back');
          } else if (c && !eco.isCharacterUnlocked(c.id)) {
            p.phase = 'confirmUnlock';
            p.unlockTarget = 'char';
            this.app.sfx('ui_select');
          } else {
            this.app.sfx('ui_select');
            this.enterPalette(p);
          }
        } else if (a === 'back') this.back(p);
        break;
      case 'confirmUnlock':
        if (a === 'confirm' || a === 'start') {
          const ok = p.unlockTarget === 'char' ? eco.unlockCharacter(c!.id) : eco.unlockPalette(c!.id, c!.palettes[p.unlockTarget]!.id);
          if (ok.ok) {
            this.burst(p, '#ffe066');
            if (p.unlockTarget === 'char') this.enterPalette(p);
            else p.phase = 'palette';
          } else {
            this.app.sfx('denied');
            this.app.toast({ kind: 'error', title: ok.reason === 'funds' ? `Not enough ${eco.currencyName}` : 'Cannot unlock', detail: `Balance: ${eco.balance}` });
            p.phase = p.unlockTarget === 'char' ? 'char' : 'palette';
          }
        } else if (a === 'back') {
          this.app.sfx('ui_back');
          p.phase = p.unlockTarget === 'char' ? 'char' : 'palette';
        }
        break;
      case 'palette': {
        const pals = c!.palettes;
        if (a === 'left' || a === 'right' || a === 'up' || a === 'down') {
          p.palette = (p.palette + (a === 'left' || a === 'up' ? -1 : 1) + pals.length) % pals.length;
          this.app.sfx('ui_move');
        } else if (a === 'confirm' || a === 'start') {
          const pal = pals[p.palette]!;
          if (!eco.isPaletteUnlocked(c!.id, pal.id)) {
            p.phase = 'confirmUnlock';
            p.unlockTarget = p.palette;
          } else this.lockIn(p);
        } else if (a === 'aux2' && c!.awakening) {
          p.awakenPreview = !p.awakenPreview;
        } else if (a === 'back') {
          this.app.sfx('ui_back');
          p.phase = 'char';
        }
        break;
      }
      default:
        break;
    }
  }

  private enterPalette(p: Picker): void {
    const c = this.cellChar(p);
    if (!c) return;
    p.phase = 'palette';
    // Avoid mirror matches with identical colors.
    const taken = this.pickers.filter((o) => o !== p && o.phase === 'locked' && this.cellChar(o) === c).map((o) => o.palette);
    p.palette = 0;
    while (taken.includes(p.palette) && p.palette < c.palettes.length - 1) p.palette++;
  }

  private lockIn(p: Picker): void {
    p.phase = 'locked';
    p.lockAnim = 24;
    this.flash = 6;
    this.app.sfx('lock_in');
    const c = this.cellChar(p);
    if (c) this.app.audio.say(c.announce ? c.name.toLowerCase().replace(/[^a-z]/g, '') : c.name, { extra: nameDictionary([c]) });
    this.burst(p, p.color);
    if (this.pickers.every((x) => x.phase === 'locked')) this.doneTimer = 50;
  }

  private back(p: Picker): void {
    this.app.sfx('ui_back');
    if (!this.opts.simultaneous) {
      const idx = this.pickers.indexOf(p);
      const prev = this.pickers[idx - 1];
      if (prev) {
        prev.phase = 'palette';
        return;
      }
    }
    if (this.pickers.every((x) => x.phase === 'char')) this.opts.onCancel();
  }

  private switchTab(d: number): void {
    this.tab = (this.tab + d + this.tabs.length) % this.tabs.length;
    const ids = this.pickers.map((p) => this.cellChar(p)?.id);
    this.buildGrid();
    this.pickers.forEach((p, i) => {
      if (p.phase !== 'char') {
        const j = this.cells.findIndex((c) => c.c?.id === ids[i]);
        if (j >= 0) p.cursor = j;
        return;
      }
      p.cursor = Math.max(0, this.cells.findIndex((c) => c.kind === 'char'));
    });
    this.app.sfx('ui_tab');
  }

  private burst(p: Picker, color: string): void {
    const x = p.slot % 2 === 0 ? 60 : VW - 60;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      this.sparks.push({ x, y: 92, vx: Math.cos(a) * 2, vy: Math.sin(a) * 2, life: 24, color });
    }
  }

  onKey(code: string): boolean {
    if (code === 'Tab') {
      this.toggleCompetitive();
      return true;
    }
    if (code === 'Escape' && this.opts.simultaneous) {
      this.opts.onCancel();
      return true;
    }
    return false;
  }

  private toggleCompetitive(): void {
    const s = this.app.svc.settings;
    s.set('gameplay', 'competitive', !s.settings.gameplay.competitive);
    this.app.sfx('ui_tab');
  }

  update(): void {
    const active = this.activePickers();
    if (this.opts.simultaneous) {
      for (const p of active) {
        for (const a of this.readers[p.controller]!.read(this.app.input.sample(p.controller as 0 | 1))) this.handle(p, a);
      }
      // Locked players can still back out.
      for (const p of this.pickers.filter((x) => x.phase === 'locked')) {
        for (const a of this.readers[p.controller]!.read(this.app.input.sample(p.controller as 0 | 1))) {
          if (a === 'back' && this.doneTimer < 0) {
            p.phase = 'palette';
            this.app.sfx('ui_back');
          }
        }
      }
    } else {
      const p = active[0];
      for (const { action } of this.app.actions) {
        if (p) this.handle(p, action);
        else if (action === 'back' && this.doneTimer > 0) {
          const last = this.pickers[this.pickers.length - 1]!;
          last.phase = 'palette';
          this.doneTimer = -1;
        }
      }
      // Mouse: hover/click cells, tabs.
      const ptr = this.app.input.pointer;
      if (p && p.phase === 'char') {
        const py = ptr.y + this.scroll;
        const inGrid = ptr.y >= GRID_Y && ptr.y < GRID_BOTTOM;
        const i = inGrid ? this.cells.findIndex((c) => ptr.x >= c.x && ptr.x < c.x + (c.kind === 'random' ? 32 : this.cs) && py >= c.y && py < c.y + (c.kind === 'random' ? 14 : this.cs)) : -1;
        if (i >= 0 && ptr.moved && i !== p.cursor) {
          p.cursor = i;
          p.awakenPreview = false;
          this.app.sfx('ui_move');
        }
        if (i >= 0 && ptr.clicked) this.handle(p, 'confirm');
        if (ptr.clicked && ptr.y >= 16 && ptr.y < 28) {
          const t = this.tabRects.findIndex(([x, w]) => ptr.x >= x && ptr.x < x + w);
          if (t >= 0 && t !== this.tab) this.switchTab(t - this.tab);
        }
      } else if (p && p.phase === 'palette' && ptr.clicked) this.handle(p, 'confirm');
      if (ptr.rightClicked && p) this.handle(p, 'back');
    }
    for (const p of this.pickers) {
      p.preview.set(this.cellChar(p));
      p.preview.update();
      if (p.lockAnim > 0) p.lockAnim--;
    }
    for (const s of this.sparks) {
      s.x += s.vx;
      s.y += s.vy;
      s.life--;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    if (this.flash > 0) this.flash--;
    if (this.doneTimer > 0 && --this.doneTimer === 0) {
      this.opts.onDone({
        characters: this.pickers.map((p) => this.cellChar(p)!.id),
        palettes: this.pickers.map((p) => this.cellChar(p)!.palettes[p.palette]!.id),
      });
    }
  }

  // ---------------------------------------------------------------- drawing

  draw(g: CanvasRenderingContext2D): void {
    const t = this.app.time;
    const eco = this.app.svc.economy;
    const competitive = this.app.svc.settings.settings.gameplay.competitive;
    backdrop(g, t, '#3a1840');
    // Top bar
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(0, 0, VW, 14);
    drawText(g, 'SELECT YOUR FIGHTER', 4, 3, { color: UI.accent });
    drawText(g, this.opts.modeLabel, VW / 2, 3, { color: UI.dim, align: 'center' });
    drawText(g, `${eco.balance} ${eco.currencyName}`, VW - 4, 3, { color: '#ffe066', align: 'right' });
    this.tabRects = drawTabs(g, this.tabs, this.tab, 16, GRID_X - 2 - Math.max(0, this.tabs.reduce((a, x) => a + textWidth(x.label) + 12, 0) - GRID_W - 4) / 2);

    // Grid (scrolls when the roster is too big even at the smallest cell size)
    this.followCursors();
    g.save();
    g.beginPath();
    g.rect(GRID_X - 12, GRID_Y - 10, GRID_W + 24, GRID_BOTTOM - GRID_Y + 10);
    g.clip();
    g.translate(0, -this.scroll);
    for (const h of this.headers) {
      drawText(g, h.label, GRID_X, h.y, { color: h.color });
      g.fillStyle = h.color;
      g.fillRect(GRID_X + textWidth(h.label) + 3, h.y + 3, GRID_W - textWidth(h.label) - 3, 1);
    }
    this.cells.forEach((cell, i) => this.drawCell(g, cell, i));
    g.restore();
    const last = this.cells[this.cells.length - 1];
    if (last && last.y + 16 > GRID_BOTTOM) {
      // Scroll hints
      const can = [this.scroll > 0, last.y + 16 - this.scroll > GRID_BOTTOM];
      if (can[0]) drawText(g, '^', GRID_X + GRID_W + 4, GRID_Y, { color: UI.accent });
      if (can[1]) drawText(g, 'v', GRID_X + GRID_W + 4, GRID_BOTTOM - 8, { color: UI.accent });
    }

    // Player panels
    if (this.pickers.length <= 2) this.pickers.forEach((p) => this.drawPanel(g, p, p.slot === 0 ? 2 : VW - 120));
    else {
      // Party battles: the picker whose turn it is, plus the whole lineup.
      const cur = this.activePickers()[0] ?? this.pickers[this.pickers.length - 1]!;
      this.drawPanel(g, cur, 2);
      this.drawLineup(g, VW - 120, cur);
    }

    // Matchup line
    const a = this.pickers[0] && this.cellChar(this.pickers[0]);
    const b = this.pickers[1] && this.cellChar(this.pickers[1]);
    g.fillStyle = 'rgba(0,0,0,0.65)';
    g.fillRect(GRID_X - 2, VH - 34, GRID_W + 4, 22);
    if (a && b) {
      const m = this.app.svc.registry.matchups;
      const ab = m.resolve(a.groups, b.groups, competitive).damage / 1000;
      const ba = m.resolve(b.groups, a.groups, competitive).damage / 1000;
      const v = competitive ? 0 : m.verdict(a.groups, b.groups);
      const col = v > 0 ? PLAYER_COLORS[0]! : v < 0 ? PLAYER_COLORS[1]! : UI.dim;
      drawText(g, v > 0 ? 'P1 TYPE ADVANTAGE' : v < 0 ? 'P2 TYPE ADVANTAGE' : 'EVEN MATCHUP', VW / 2, VH - 32, { color: col, align: 'center' });
      drawText(g, `P1 ${ab.toFixed(2)}x   P2 ${ba.toFixed(2)}x`, VW / 2, VH - 23, { color: UI.text, align: 'center' });
    } else if (a) {
      drawText(g, a.title, VW / 2, VH - 28, { color: UI.dim, align: 'center' });
    }
    // Mode toggle + hints
    g.fillStyle = 'rgba(0,0,0,0.7)';
    g.fillRect(0, VH - 11, VW, 11);
    drawText(g, competitive ? 'COMPETITIVE: NO TYPE BONUS' : 'NEUTRAL: TYPE BONUS ON', 4, VH - 9, { color: competitive ? UI.info : UI.accent, shadow: null });
    drawText(g, 'TAB mode Q/E tabs U rnd L awaken', VW - 4, VH - 9, { color: UI.dim, align: 'right', shadow: null });

    for (const s of this.sparks) {
      g.globalAlpha = s.life / 24;
      g.fillStyle = s.color;
      g.fillRect(Math.round(s.x), Math.round(s.y), 2, 2);
    }
    g.globalAlpha = 1;
    if (this.flash > 0) {
      g.fillStyle = `rgba(255,255,255,${this.flash / 10})`;
      g.fillRect(0, 0, VW, VH);
    }
    if (this.doneTimer > 0) {
      const s = Math.min(1, (50 - this.doneTimer) / 10);
      g.fillStyle = `rgba(0,0,0,${0.5 * s})`;
      g.fillRect(0, 90, VW, 28);
      drawText(g, "LET'S BRAWL!", VW / 2, 96, { color: UI.accent, scale: 2, align: 'center' });
    }
  }

  private drawLineup(g: CanvasRenderingContext2D, x: number, cur: Picker): void {
    const y = 30;
    panel(g, x, y, 118, VH - y - 14, UI.line);
    drawText(g, this.opts.modeLabel, x + 3, y + 3, { color: UI.accent });
    this.pickers.forEach((p, i) => {
      const yy = y + 16 + i * 34;
      const c = this.cellChar(p);
      if (p === cur) {
        g.fillStyle = 'rgba(255,255,255,0.08)';
        g.fillRect(x + 1, yy - 2, 116, 32);
      }
      drawText(g, `${p.slot + 1}P ${this.opts.slotLabels[p.slot] ?? ''}`, x + 3, yy, { color: p.color });
      const img = c ? this.app.sprites.icon(c, { kind: 'palette', id: c.palettes[p.palette]?.id ?? c.palettes[0]!.id }) : null;
      if (img && p.phase !== 'char') g.drawImage(img, x + 84, yy - 1, 30, 30);
      const name = p.phase === 'char' ? (p === cur ? 'choosing...' : '-') : c ? c.name : 'RANDOM';
      drawText(g, name.slice(0, 16), x + 3, yy + 10, { color: p.phase === 'locked' ? '#ffffff' : UI.dim });
      if (p.phase === 'locked') drawText(g, 'READY', x + 3, yy + 19, { color: UI.good });
    });
  }

  private drawCell(g: CanvasRenderingContext2D, cell: Cell, i: number): void {
    const CELL = this.cs;
    const eco = this.app.svc.economy;
    const hovered = this.pickers.filter((p) => p.cursor === i);
    if (cell.kind === 'random') {
      panel(g, cell.x, cell.y, 32, 14, UI.line, UI.bg2);
      drawText(g, '?RND', cell.x + 16, cell.y + 4, { color: UI.accent, align: 'center' });
    } else {
      const c = cell.c!;
      const unlocked = eco.isCharacterUnlocked(c.id);
      const gc = this.groupColor(c.groups[0]);
      g.fillStyle = '#000';
      g.fillRect(cell.x - 1, cell.y - 1, CELL + 2, CELL + 2);
      g.fillStyle = unlocked ? '#1c1838' : '#0c0a14';
      g.fillRect(cell.x, cell.y, CELL, CELL);
      // Group stripe (primary + secondary)
      g.fillStyle = gc;
      g.fillRect(cell.x, cell.y, CELL, 2);
      const sec = c.groups[1];
      if (sec) {
        g.fillStyle = this.groupColor(sec);
        g.fillRect(cell.x + CELL - 8, cell.y, 8, 2);
      }
      const img = unlocked
        ? this.matchSprites().icon(c, { kind: 'palette', id: c.palettes[0]!.id })
        : this.matchSprites().icon(c, { kind: 'tint', color: '#2a2440', alpha: 1 });
      if (img) {
        // Smaller cells show a close-up of the portrait instead of shrinking it.
        const k = CELL - 1;
        const sx = Math.round((img.width - CELL) / 2) + Math.round((img.width - CELL) / 4);
        if (CELL >= img.width) g.drawImage(img, cell.x, cell.y + 1);
        else g.drawImage(img, Math.min(img.width - CELL, sx), Math.round((img.height - k) / 3), CELL, k, cell.x, cell.y + 1, CELL, k);
      }
      if (!unlocked) {
        lockIcon(g, cell.x + 3, cell.y + 5);
        if (CELL >= 32) drawText(g, c.giftOnly ? 'GIFT' : String(c.unlockCost), cell.x + CELL - 1, cell.y + CELL - 8, { color: c.giftOnly ? '#ff9ad8' : '#ffe066', align: 'right' });
      }
      if (c.origin) drawText(g, '+', cell.x + 2, cell.y + CELL - 8, { color: '#ff8ad8' });
    }
    // Cursors
    hovered.forEach((p, k) => {
      const blink = Math.floor(this.app.time * 6) % 2 === 0 || p.phase !== 'char';
      if (!blink) return;
      const inset = k * 2;
      const h = cell.kind === 'random' ? 14 : CELL;
      const W = cell.kind === 'random' ? 32 : CELL;
      g.fillStyle = p.color;
      g.fillRect(cell.x - 2 + inset, cell.y - 2 + inset, W + 4 - inset * 2, 1);
      g.fillRect(cell.x - 2 + inset, cell.y + h + 1 - inset, W + 4 - inset * 2, 1);
      g.fillRect(cell.x - 2 + inset, cell.y - 2 + inset, 1, h + 4 - inset * 2);
      g.fillRect(cell.x + W + 1 - inset, cell.y - 2 + inset, 1, h + 4 - inset * 2);
      drawText(g, `${p.slot + 1}P`, cell.x + (k ? W - 10 : 0), cell.y - 9, { color: p.color });
    });
  }

  /** Character-select shares the app-level sprite cache with matches. */
  private matchSprites() {
    return this.app.sprites;
  }

  private drawPanel(g: CanvasRenderingContext2D, p: Picker, x: number): void {
    const c = this.cellChar(p);
    const eco = this.app.svc.economy;
    const reg = this.app.svc.registry;
    const w = 118;
    const y = 30;
    panel(g, x, y, w, VH - y - 14, p.phase === 'locked' ? p.color : UI.line);
    drawText(g, `${p.slot + 1}P ${this.opts.slotLabels[p.slot] ?? ''}`, x + 3, y + 3, { color: p.color });
    if (!c) {
      drawText(g, 'RANDOM', x + w / 2, y + 60, { color: UI.accent, align: 'center', scale: 2 });
      return;
    }
    const unlocked = eco.isCharacterUnlocked(c.id);
    drawText(g, c.name.toUpperCase(), x + 3, y + 12, { color: '#ffffff' });
    // Group badges
    let bx = x + 3;
    for (const gid of c.groups) {
      const gname = reg.matchups.groups.get(gid)?.name ?? gid;
      const bw = textWidth(gname) + 4;
      g.fillStyle = this.groupColor(gid);
      g.fillRect(bx, y + 21, bw, 9);
      drawText(g, gname, bx + 2, y + 22, { color: '#0c0a18', shadow: null });
      bx += bw + 2;
    }
    // Animated preview (2x), awakening palette when previewing.
    const fr = p.preview.frame();
    const pal = p.awakenPreview && c.awakening ? c.awakening.palette : c.palettes[p.palette]?.id ?? c.palettes[0]!.id;
    const variant = unlocked ? ({ kind: 'palette', id: pal } as const) : ({ kind: 'tint', color: '#2a2440', alpha: 1 } as const);
    const img = fr ? this.app.sprites.get(c, fr.sprite, variant) : null;
    const zoom = p.lockAnim > 0 ? 2 + p.lockAnim / 24 : 2;
    const cx = x + w / 2;
    const groundY = y + 110;
    if (p.phase === 'char' || p.phase === 'confirmUnlock') drawText(g, c.title.slice(0, 19), x + 3, y + 32, { color: UI.dim });
    if (p.awakenPreview && c.awakening) {
      g.globalAlpha = 0.3 + 0.15 * Math.sin(this.app.time * 10);
      g.fillStyle = c.awakening.auraColor;
      g.fillRect(cx - 26, groundY - 66, 52, 66);
      g.globalAlpha = 1;
      for (let i = 0; i < 6; i++) {
        const yy = groundY - ((this.app.time * 40 + i * 11) % 64);
        g.fillStyle = c.awakening.auraColor;
        g.fillRect(cx - 22 + ((i * 17) % 44), Math.round(yy), 1, 2);
      }
    }
    if (img && fr) {
      g.imageSmoothingEnabled = false;
      const [pvx, pvy] = this.app.sprites.framePivot(c, fr);
      // Big sheet sprites preview at 1.5x, tiny procedural ones at 2x.
      const z = c.sprite.type === 'sheet' ? zoom * 0.75 : zoom;
      const dw = Math.round(img.width * z);
      const dh = Math.round(img.height * z);
      g.drawImage(img, Math.round(cx - pvx * z), Math.round(groundY - pvy * z), dw, dh);
    }
    if (!unlocked) {
      lockIcon(g, cx - 3, y + 55, UI.accent);
      if (c.giftOnly) {
        drawText(g, 'Holiday gift', cx, y + 66, { color: '#ff9ad8', align: 'center' });
        wrapText(eco.giftHolidayFor(c.id) ?? 'Event only', 100).slice(0, 2).forEach((l, i) => drawText(g, l, cx, y + 75 + i * 9, { color: UI.dim, align: 'center' }));
      } else {
        drawText(g, `${c.unlockCost} ${eco.currencyName}`, cx, y + 66, { color: '#ffe066', align: 'center' });
        drawText(g, 'Confirm to unlock', cx, y + 75, { color: UI.dim, align: 'center' });
      }
    }
    let ly = groundY + 2;
    if (p.awakenPreview && c.awakening) {
      const aw = c.awakening;
      drawText(g, `AWAKENING: ${aw.name}`, x + 3, ly, { color: aw.auraColor });
      ly += 9;
      const trig = aw.triggerType === 'meter' ? `Cost: ${aw.triggerAmount / 1000} bars` : aw.triggerType === 'lowHp' ? `Below ${aw.triggerAmount}% HP` : `${aw.triggerAmount} stacks`;
      drawText(g, trig + (aw.duration > 0 ? ` / ${Math.round(aw.duration / 60)}s` : ' / rest of round'), x + 3, ly, { color: UI.text });
      ly += 9;
      for (const line of wrapText(aw.description, w - 6).slice(0, 3)) {
        drawText(g, line, x + 3, ly, { color: UI.dim });
        ly += 8;
      }
    } else {
      // Radar stat bars
      // Radar stats in two columns (POW SPD RNG | DEF TEC).
      RADAR.forEach(([k, label], i) => {
        const col = i < 3 ? 0 : 1;
        const rx = x + 3 + col * 58;
        const ry = ly + (i % 3) * 8;
        drawText(g, label, rx, ry, { color: UI.dim });
        bar(g, rx + 20, ry + 2, 32, 3, (c.radar[k] ?? 0) / 5, this.groupColor(c.groups[0]));
      });
      ly += 25;
      if (c.awakening) drawText(g, `AWK: ${c.awakening.name}`.slice(0, 19), x + 3, ly, { color: c.awakening.auraColor });
    }
    // Strong / weak vs
    const strong = reg.matchups.strongAgainst(c.groups).map((gid) => reg.matchups.groups.get(gid)?.name ?? gid);
    const weak = reg.matchups.weakAgainst(c.groups).map((gid) => reg.matchups.groups.get(gid)?.name ?? gid);
    const by = y + 155;
    drawText(g, `↑ ${(strong.join(' ') || '-').toUpperCase()}`.slice(0, 19), x + 3, by, { color: UI.good });
    drawText(g, `↓ ${(weak.join(' ') || '-').toUpperCase()}`.slice(0, 19), x + 3, by + 8, { color: UI.bad });

    // Palette selector
    if (p.phase === 'palette' || p.phase === 'locked' || (p.phase === 'confirmUnlock' && p.unlockTarget !== 'char')) {
      const pals = c.palettes;
      const sy = y + 32;
      pals.forEach((pp, i) => {
        const sx = x + 4 + i * 12;
        g.fillStyle = '#000';
        g.fillRect(sx - 1, sy - 1, 10, 10);
        const sw = this.app.sprites.swatch(c, pp.id, 2);
        g.fillStyle = sw[0] ?? '#fff';
        g.fillRect(sx, sy, 8, 8);
        g.fillStyle = sw[1] ?? '#fff';
        g.fillRect(sx, sy + 5, 8, 3);
        if (!eco.isPaletteUnlocked(c.id, pp.id)) {
          g.fillStyle = 'rgba(0,0,0,0.6)';
          g.fillRect(sx, sy, 8, 8);
        }
        if (i === p.palette) {
          g.fillStyle = p.color;
          g.fillRect(sx - 2, sy + 10, 12, 1);
        }
      });
      const cur = pals[p.palette]!;
      const locked = !eco.isPaletteUnlocked(c.id, cur.id);
      drawText(g, locked ? `${cur.name} (${cur.unlockCost ?? 0})` : cur.name, x + 4, sy + 13, { color: locked ? '#ffe066' : UI.text });
    }

    if (p.phase === 'locked') {
      const s = p.lockAnim > 12 ? 2 : 1;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(x + 1, y + 84, w - 2, s === 2 ? 18 : 11);
      drawText(g, s === 2 ? 'LOCKED!' : 'LOCKED IN!', x + w / 2, y + 86, { color: p.color, scale: s, align: 'center' });
    }
    if (p.phase === 'confirmUnlock') {
      const name = p.unlockTarget === 'char' ? c.name : c.palettes[p.unlockTarget]!.name;
      const cost = p.unlockTarget === 'char' ? c.unlockCost : c.palettes[p.unlockTarget]!.unlockCost ?? 0;
      panel(g, x + 4, y + 50, w - 8, 44, UI.accent, '#1a1030');
      drawText(g, `Unlock ${name}?`, x + w / 2, y + 55, { color: '#ffffff', align: 'center' });
      drawText(g, `${cost} ${eco.currencyName}`, x + w / 2, y + 65, { color: '#ffe066', align: 'center' });
      drawText(g, `You have ${eco.balance}`, x + w / 2, y + 74, { color: eco.balance >= cost ? UI.good : UI.bad, align: 'center' });
      drawText(g, 'OK: yes  Back: no', x + w / 2, y + 83, { color: UI.dim, align: 'center' });
    }
  }
}
