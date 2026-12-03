/**
 * Generic list menu scene (used by sub-menus, ladder/chapter pickers, replay
 * browser, pause menus). Supply items and an optional side-panel painter.
 */
import type { TrackId } from '../../engine/audio/audioManager';
import { drawText, wrapText } from '../../engine/render/font';
import { VH, VW } from '../../engine/render/screen';
import type { App, Scene } from '../app';
import { backdrop, hint, MenuList, panel, title, UI, type MenuItem } from '../ui/widgets';

export interface MenuSceneOptions {
  title: string;
  subtitle?: string;
  items: MenuItem[] | (() => MenuItem[]);
  music?: TrackId;
  /** Draw as a centered box over the previous scene. */
  overlay?: boolean;
  width?: number;
  /** Extra panel on the right (x, y, w, h given). */
  side?: (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void;
  onBack?: () => void;
  hint?: string;
}

export class MenuScene implements Scene {
  readonly list: MenuList;
  music?: TrackId;
  overlay: boolean;

  constructor(protected readonly app: App, protected readonly opts: MenuSceneOptions) {
    this.music = opts.music;
    this.overlay = !!opts.overlay;
    const w = opts.width ?? (opts.side ? 170 : 220);
    const rows = opts.overlay ? 10 : 14;
    const x = opts.side ? 16 : Math.round((VW - w) / 2);
    const y = opts.overlay ? 60 : 44;
    this.list = new MenuList(this.items(), x, y, w, rows, app.menuSounds);
  }

  private items(): MenuItem[] {
    return typeof this.opts.items === 'function' ? this.opts.items() : this.opts.items;
  }

  resume(): void {
    this.list.setItems(this.items());
  }

  refresh(): void {
    this.list.setItems(this.items());
  }

  update(): void {
    for (const { action } of this.app.actions) {
      if (this.list.handle(action)) continue;
      if (action === 'back') {
        this.app.sfx('ui_back');
        if (this.opts.onBack) this.opts.onBack();
        else this.app.pop();
        return;
      }
    }
    this.list.pointer(this.app.input.pointer);
    if (this.app.input.pointer.rightClicked) {
      this.app.sfx('ui_back');
      if (this.opts.onBack) this.opts.onBack();
      else this.app.pop();
    }
  }

  draw(g: CanvasRenderingContext2D): void {
    const t = this.app.time;
    if (this.overlay) {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(0, 0, VW, VH);
      const l = this.list;
      const h = Math.min(l.items.length, l.rows) * l.rowH + 30;
      panel(g, l.x - 8, l.y - 24, l.w + 16, h + 4, UI.select);
      drawText(g, this.opts.title, VW / 2, l.y - 18, { color: UI.accent, align: 'center' });
    } else {
      backdrop(g, t);
      title(g, this.opts.title, this.opts.subtitle);
      const l = this.list;
      panel(g, l.x - 6, l.y - 4, l.w + 14, l.rows * l.rowH + 8);
      if (this.opts.side) {
        const sx = l.x + l.w + 16;
        panel(g, sx, l.y - 4, VW - sx - 10, l.rows * l.rowH + 8);
        this.opts.side(g, sx + 4, l.y, VW - sx - 18, l.rows * l.rowH);
      }
    }
    this.list.draw(g, t);
    const help = this.list.helpText();
    if (help && !this.overlay) {
      const lines = wrapText(help, VW - 20);
      lines.slice(0, 2).forEach((ln, i) => drawText(g, ln, VW / 2, VH - 32 + i * 9, { color: UI.info, align: 'center' }));
    }
    if (!this.overlay) hint(g, this.opts.hint ?? 'Arrows/WASD move  Enter/J select  Esc/K back  Mouse OK');
  }
}
