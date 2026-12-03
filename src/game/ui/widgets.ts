/**
 * Pixel UI kit for menus: theme colors, panels, a keyboard/pad/mouse-driven
 * MenuList with value rows (cycles, sliders, toggles, actions), tabs and
 * small drawing helpers. Everything draws on the 384x216 virtual screen.
 */
import { drawText, textWidth } from '../../engine/render/font';
import { VH, VW } from '../../engine/render/screen';
import type { MenuAction, PointerState } from '../../engine/input/inputManager';

export const UI = {
  bg0: '#0c0a18',
  bg1: '#161230',
  bg2: '#221c46',
  line: '#4a3f8a',
  text: '#ece8ff',
  dim: '#8a82b4',
  accent: '#ffcc33',
  good: '#7ee06a',
  bad: '#ff6a6a',
  info: '#7ad0ff',
  select: '#ff5aa0',
};

export function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, border = UI.line, fill = UI.bg1): void {
  g.fillStyle = '#000000';
  g.fillRect(x - 1, y - 1, w + 2, h + 2);
  g.fillStyle = fill;
  g.fillRect(x, y, w, h);
  g.fillStyle = border;
  g.fillRect(x, y, w, 1);
  g.fillRect(x, y + h - 1, w, 1);
  g.fillRect(x, y, 1, h);
  g.fillRect(x + w - 1, y, 1, h);
  g.fillStyle = 'rgba(255,255,255,0.06)';
  g.fillRect(x + 1, y + 1, w - 2, 1);
}

/** Animated starfield-ish menu backdrop. */
let stillBackdrops = false;
/** Reduced motion: menu backgrounds stop scrolling. */
export function setStillBackdrops(v: boolean): void {
  stillBackdrops = v;
}

export function backdrop(g: CanvasRenderingContext2D, t: number, tint = '#2a1f5c'): void {
  if (stillBackdrops) t = 0;
  g.fillStyle = UI.bg0;
  g.fillRect(0, 0, VW, VH);
  g.fillStyle = tint;
  for (let i = 0; i < 18; i++) {
    const y = (i * 12 + Math.floor(t * 8)) % (VH + 12) - 12;
    g.globalAlpha = 0.25;
    g.fillRect(0, y, VW, 6);
  }
  g.globalAlpha = 1;
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 40; i++) {
    const x = (i * 97 + Math.floor(t * (10 + (i % 5) * 6))) % VW;
    const y = (i * 53) % VH;
    g.globalAlpha = 0.3 + (i % 3) * 0.2;
    g.fillRect(VW - x, y, 1, 1);
  }
  g.globalAlpha = 1;
}

export function title(g: CanvasRenderingContext2D, text: string, sub?: string): void {
  g.fillStyle = 'rgba(0,0,0,0.5)';
  g.fillRect(0, 4, VW, sub ? 26 : 18);
  drawText(g, text, VW / 2, 7, { color: UI.accent, scale: 2, align: 'center' });
  if (sub) drawText(g, sub, VW / 2, 22, { color: UI.dim, align: 'center' });
}

export function hint(g: CanvasRenderingContext2D, text: string): void {
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillRect(0, VH - 11, VW, 11);
  drawText(g, text, VW / 2, VH - 9, { color: UI.dim, align: 'center', shadow: null });
}

export function bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ratio: number, color: string, back = '#1a1630'): void {
  g.fillStyle = '#000';
  g.fillRect(x - 1, y - 1, w + 2, h + 2);
  g.fillStyle = back;
  g.fillRect(x, y, w, h);
  g.fillStyle = color;
  g.fillRect(x, y, Math.round(w * Math.max(0, Math.min(1, ratio))), h);
}

export function lockIcon(g: CanvasRenderingContext2D, x: number, y: number, color = UI.accent): void {
  g.fillStyle = color;
  g.fillRect(x + 1, y, 3, 1);
  g.fillRect(x, y + 1, 1, 2);
  g.fillRect(x + 4, y + 1, 1, 2);
  g.fillRect(x - 1, y + 3, 7, 5);
  g.fillStyle = '#000';
  g.fillRect(x + 2, y + 5, 1, 2);
}

// ------------------------------------------------------------------ MenuList

export interface MenuItem {
  label: string;
  /** Right-aligned value text (cycles / toggles / sliders). */
  value?: () => string;
  /** Slider: 0..1 drawn as a bar. */
  slider?: () => number;
  onConfirm?: () => void;
  onLeft?: () => void;
  onRight?: () => void;
  onAux?: () => void;
  disabled?: () => boolean;
  /** Help text shown at the bottom when focused. */
  help?: string | (() => string);
  color?: string;
  /** Section header (not selectable). */
  header?: boolean;
}

export interface MenuSounds {
  move(): void;
  select(): void;
  denied(): void;
}

export class MenuList {
  index = 0;
  scroll = 0;
  constructor(
    public items: MenuItem[],
    public x: number,
    public y: number,
    public w: number,
    public rows = 12,
    private readonly sounds: MenuSounds | null = null,
    public rowH = 11,
  ) {
    this.index = items.findIndex((i) => !i.header);
    if (this.index < 0) this.index = 0;
  }

  setItems(items: MenuItem[]): void {
    this.items = items;
    if (this.index >= items.length || items[this.index]?.header) this.index = Math.max(0, items.findIndex((i) => !i.header));
  }

  get focused(): MenuItem | undefined {
    return this.items[this.index];
  }

  private move(d: number): void {
    const n = this.items.length;
    if (!n) return;
    let i = this.index;
    for (let k = 0; k < n; k++) {
      i = (i + d + n) % n;
      if (!this.items[i]!.header) break;
    }
    if (i !== this.index) this.sounds?.move();
    this.index = i;
    this.ensureVisible();
  }

  private ensureVisible(): void {
    if (this.index < this.scroll) this.scroll = this.index;
    if (this.index >= this.scroll + this.rows) this.scroll = this.index - this.rows + 1;
    if (this.scroll > 0 && this.items[this.scroll - 1]?.header && this.index === this.scroll) this.scroll--;
  }

  /** Returns true if the action was used. */
  handle(a: MenuAction): boolean {
    const it = this.focused;
    const disabled = it?.disabled?.() ?? false;
    switch (a) {
      case 'up':
        this.move(-1);
        return true;
      case 'down':
        this.move(1);
        return true;
      case 'left':
        if (it?.onLeft && !disabled) {
          it.onLeft();
          this.sounds?.move();
          return true;
        }
        return false;
      case 'right':
        if (it?.onRight && !disabled) {
          it.onRight();
          this.sounds?.move();
          return true;
        }
        return false;
      case 'confirm':
        if (!it) return false;
        if (disabled) {
          this.sounds?.denied();
          return true;
        }
        if (it.onConfirm) {
          this.sounds?.select();
          it.onConfirm();
          return true;
        }
        if (it.onRight) {
          it.onRight();
          this.sounds?.move();
          return true;
        }
        return false;
      case 'aux':
        if (it?.onAux && !disabled) {
          it.onAux();
          return true;
        }
        return false;
      default:
        return false;
    }
  }

  /** Mouse support: hover focuses, click confirms, wheel scrolls. */
  pointer(p: PointerState): void {
    if (p.wheel) {
      this.scroll = Math.max(0, Math.min(Math.max(0, this.items.length - this.rows), this.scroll + p.wheel));
    }
    if (p.x < this.x || p.x >= this.x + this.w || p.y < this.y) return;
    const row = Math.floor((p.y - this.y) / this.rowH);
    if (row < 0 || row >= this.rows) return;
    const i = this.scroll + row;
    const it = this.items[i];
    if (!it || it.header) return;
    if (p.moved && i !== this.index) {
      this.index = i;
      this.sounds?.move();
    }
    if (p.clicked) {
      this.index = i;
      // Click on the right half of a value row steps it; else confirm.
      if (it.value && !it.onConfirm && p.x < this.x + this.w / 2 && it.onLeft) this.handle('left');
      else this.handle('confirm');
    }
  }

  draw(g: CanvasRenderingContext2D, t: number): void {
    const visible = this.items.slice(this.scroll, this.scroll + this.rows);
    visible.forEach((it, k) => {
      const i = this.scroll + k;
      const y = this.y + k * this.rowH;
      if (it.header) {
        drawText(g, it.label, this.x + 2, y + 2, { color: it.color ?? UI.info });
        g.fillStyle = UI.line;
        g.fillRect(this.x + textWidth(it.label) + 6, y + 5, this.w - textWidth(it.label) - 8, 1);
        return;
      }
      const sel = i === this.index;
      const disabled = it.disabled?.() ?? false;
      if (sel) {
        g.fillStyle = UI.bg2;
        g.fillRect(this.x, y, this.w, this.rowH - 1);
        g.fillStyle = UI.select;
        g.fillRect(this.x, y, 2, this.rowH - 1);
        const blink = Math.floor(t * 4) % 2 === 0;
        if (blink) drawText(g, '>', this.x + 4, y + 2, { color: UI.accent });
      }
      const color = disabled ? '#5a5478' : it.color ?? (sel ? '#ffffff' : UI.text);
      drawText(g, it.label, this.x + 12, y + 2, { color });
      const sv = it.slider?.();
      if (sv !== undefined) {
        const bw = 60;
        const bx = this.x + this.w - bw - 34;
        bar(g, bx, y + 3, bw, 4, sv, sel ? UI.accent : UI.info);
      }
      if (it.value) {
        const v = it.value();
        const vx = this.x + this.w - 4;
        drawText(g, sel && (it.onLeft || it.onRight) ? `< ${v} >` : v, vx, y + 2, { color: sel ? UI.accent : UI.dim, align: 'right' });
      }
    });
    if (this.items.length > this.rows) {
      const h = this.rows * this.rowH;
      const th = Math.max(6, Math.round((h * this.rows) / this.items.length));
      const ty = this.y + Math.round(((h - th) * this.scroll) / Math.max(1, this.items.length - this.rows));
      g.fillStyle = UI.bg2;
      g.fillRect(this.x + this.w + 2, this.y, 2, h);
      g.fillStyle = UI.line;
      g.fillRect(this.x + this.w + 2, ty, 2, th);
    }
  }

  helpText(): string {
    const h = this.focused?.help;
    return typeof h === 'function' ? h() : h ?? '';
  }
}

/** Tabs bar; returns hit-test rects for mouse. */
export function drawTabs(g: CanvasRenderingContext2D, tabs: Array<{ label: string; color?: string }>, active: number, y: number, x0 = 4): Array<[number, number]> {
  let x = x0;
  const rects: Array<[number, number]> = [];
  tabs.forEach((t, i) => {
    const w = textWidth(t.label) + 10;
    const on = i === active;
    g.fillStyle = on ? t.color ?? UI.select : UI.bg2;
    g.fillRect(x, y, w, 11);
    g.fillStyle = '#000';
    g.fillRect(x, y + 11, w, 1);
    drawText(g, t.label, x + 5, y + 2, { color: on ? '#0c0a18' : t.color ?? UI.dim, shadow: null });
    rects.push([x, w]);
    x += w + 2;
  });
  return rects;
}

/** Cycle helper for option lists. */
export function cycle<T>(list: readonly T[], current: T, dir: number): T {
  const i = list.indexOf(current);
  return list[(i + dir + list.length * 4) % list.length]!;
}
