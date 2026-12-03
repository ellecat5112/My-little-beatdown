/**
 * Pixel-perfect screen: everything is drawn to a 384x216 virtual canvas and
 * then blitted to the display canvas with nearest-neighbor integer scaling
 * (letterboxed). "Low-DPI canvas" ignores devicePixelRatio so high-DPI laptop
 * panels do not quadruple fill-rate cost.
 */
import type { RenderScale } from '../settings/settings';

export const VW = 384;
export const VH = 216;

export class Screen {
  readonly virtual: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  readonly display: HTMLCanvasElement;
  readonly dg: CanvasRenderingContext2D;
  scale = 1;
  offX = 0;
  offY = 0;
  dpr = 1;
  private cssW = 0;
  private cssH = 0;

  constructor(display: HTMLCanvasElement, private renderScale: RenderScale, private lowDpi: boolean) {
    this.display = display;
    this.dg = display.getContext('2d', { alpha: false })!;
    this.virtual = document.createElement('canvas');
    this.virtual.width = VW;
    this.virtual.height = VH;
    this.g = this.virtual.getContext('2d', { alpha: false })!;
    this.g.imageSmoothingEnabled = false;
    window.addEventListener('resize', () => this.layout());
    this.layout();
  }

  configure(renderScale: RenderScale, lowDpi: boolean): void {
    this.renderScale = renderScale;
    this.lowDpi = lowDpi;
    this.layout();
  }

  layout(): void {
    const ww = window.innerWidth;
    const wh = window.innerHeight;
    this.dpr = this.lowDpi ? 1 : Math.max(1, Math.round(window.devicePixelRatio || 1));
    const maxFit = Math.max(1, Math.floor(Math.min((ww * this.dpr) / VW, (wh * this.dpr) / VH)));
    let s = this.renderScale === 'auto' ? maxFit : Math.min(maxFit, parseInt(this.renderScale, 10) * this.dpr);
    s = Math.max(1, s);
    this.scale = s;
    this.cssW = ww;
    this.cssH = wh;
    this.display.width = Math.floor(ww * this.dpr);
    this.display.height = Math.floor(wh * this.dpr);
    this.display.style.width = `${ww}px`;
    this.display.style.height = `${wh}px`;
    this.offX = Math.floor((this.display.width - VW * s) / 2);
    this.offY = Math.floor((this.display.height - VH * s) / 2);
    this.dg.imageSmoothingEnabled = false;
  }

  /** Convert a CSS-pixel point on the display canvas to virtual coordinates. */
  toVirtual(cx: number, cy: number): [number, number] {
    return [Math.floor((cx * this.dpr - this.offX) / this.scale), Math.floor((cy * this.dpr - this.offY) / this.scale)];
  }

  present(): void {
    if (window.innerWidth !== this.cssW || window.innerHeight !== this.cssH) this.layout();
    const dg = this.dg;
    dg.fillStyle = '#07060b';
    dg.fillRect(0, 0, this.display.width, this.display.height);
    dg.imageSmoothingEnabled = false;
    dg.drawImage(this.virtual, 0, 0, VW, VH, this.offX, this.offY, VW * this.scale, VH * this.scale);
  }

  /** Map virtual coordinates to display pixels (for hi-res debug text). */
  toDisplay(x: number, y: number): [number, number] {
    return [this.offX + x * this.scale, this.offY + y * this.scale];
  }
}
