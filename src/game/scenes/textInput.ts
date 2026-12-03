/**
 * Modal text entry (player name, server address, room code, password, chat).
 * Keyboard only (with paste support); gamepad users can still confirm or
 * cancel. Characters are limited to what the bitmap font can draw.
 */
import { drawText, textWidth } from '../../engine/render/font';
import { VH, VW } from '../../engine/render/screen';
import type { App, Scene } from '../app';
import { panel, UI } from '../ui/widgets';

export interface TextInputOptions {
  title: string;
  initial?: string;
  maxLength?: number;
  /** Shown under the field. */
  help?: string;
  /** Mask characters (passwords). */
  secret?: boolean;
  /** Force upper case (room codes). */
  upper?: boolean;
  /** Extra character filter. */
  allow?: RegExp;
  /** Return an error message to refuse the value. */
  validate?: (v: string) => string | null;
  onDone(value: string): void;
  onCancel?(): void;
}

const PRINTABLE = /^[\x20-\x7e]$/;

export class TextInputScene implements Scene {
  overlay = true;
  private value: string;
  private error: string | null = null;
  private closed = false;

  constructor(private readonly app: App, private readonly o: TextInputOptions) {
    this.value = (o.initial ?? '').slice(0, o.maxLength ?? 32);
  }

  enter(): void {
    this.app.input.beginText((key, code) => this.onText(key, code));
  }

  resume(): void {
    this.enter();
  }

  exit(): void {
    this.app.input.endText();
  }

  private onText(key: string, code: string): void {
    if (this.closed) return;
    if (code === 'Enter' || code === 'NumpadEnter') return this.commit();
    if (code === 'Escape') return this.cancel();
    if (code === 'Backspace') {
      this.value = this.value.slice(0, -1);
      this.error = null;
      return;
    }
    if (key.length !== 1 || !PRINTABLE.test(key)) return;
    if (this.o.allow && !this.o.allow.test(key)) return;
    if (this.value.length >= (this.o.maxLength ?? 32)) return;
    this.value += this.o.upper ? key.toUpperCase() : key;
    this.error = null;
  }

  private commit(): void {
    const v = this.value.trim();
    const err = this.o.validate?.(v) ?? null;
    if (err) {
      this.error = err;
      this.app.sfx('denied');
      return;
    }
    this.closed = true;
    this.app.sfx('ui_select');
    this.app.pop();
    this.o.onDone(v);
  }

  private cancel(): void {
    this.closed = true;
    this.app.sfx('ui_back');
    this.app.pop();
    this.o.onCancel?.();
  }

  update(): void {
    // Gamepad: A confirms, B cancels (keyboard goes through onKey).
    for (const { action } of this.app.actions) {
      if (action === 'confirm') return this.commit();
      if (action === 'back') return this.cancel();
    }
  }

  draw(g: CanvasRenderingContext2D): void {
    g.fillStyle = 'rgba(0,0,0,0.65)';
    g.fillRect(0, 0, VW, VH);
    const w = 240;
    const x = (VW - w) / 2;
    const y = 70;
    panel(g, x, y, w, 64, UI.select);
    drawText(g, this.o.title, VW / 2, y + 6, { color: UI.accent, align: 'center' });
    g.fillStyle = '#0c0a18';
    g.fillRect(x + 10, y + 20, w - 20, 13);
    const shown = this.o.secret ? '*'.repeat(this.value.length) : this.value;
    // Keep the end of long values visible.
    const maxChars = Math.floor((w - 28) / 6);
    const visible = shown.length > maxChars ? shown.slice(shown.length - maxChars) : shown;
    drawText(g, visible, x + 14, y + 23, { color: UI.text, shadow: null });
    if (Math.floor(this.app.time * 2) % 2 === 0) {
      g.fillStyle = UI.accent;
      g.fillRect(x + 14 + textWidth(visible) + 2, y + 22, 1, 9);
    }
    drawText(g, this.error ?? this.o.help ?? '', VW / 2, y + 38, { color: this.error ? UI.bad : UI.dim, align: 'center' });
    drawText(g, 'Enter: OK   Esc: cancel   Ctrl+V: paste', VW / 2, y + 50, { color: UI.dim, align: 'center' });
  }
}
