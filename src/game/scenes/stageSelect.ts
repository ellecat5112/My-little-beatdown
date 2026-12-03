/**
 * Stage select with a live (cached) parallax preview of each layout.
 */
import type { TrackId } from '../../engine/audio/audioManager';
import { drawText, wrapText } from '../../engine/render/font';
import { VW } from '../../engine/render/screen';
import { StageRenderer } from '../../engine/render/stageRenderer';
import type { CompiledStage } from '../../engine/sim/types';
import type { App, Scene } from '../app';
import { backdrop, hint, MenuList, panel, title, UI } from '../ui/widgets';

export class StageSelectScene implements Scene {
  music: TrackId = 'select';
  private readonly list: MenuList;
  private readonly preview = new StageRenderer();
  private readonly stages: CompiledStage[];

  constructor(private readonly app: App, private readonly onPick: (stageId: string) => void, private readonly onBack: () => void) {
    this.stages = [...app.svc.registry.stages.values()];
    this.list = new MenuList(
      this.stages.map((s) => ({
        label: s.name,
        value: () => `${s.layouts.length} area${s.layouts.length > 1 ? 's' : ''}`,
        onConfirm: () => this.onPick(s.id),
      })),
      12,
      44,
      150,
      12,
      app.menuSounds,
    );
  }

  update(): void {
    for (const { action } of this.app.actions) {
      if (this.list.handle(action)) continue;
      if (action === 'back') {
        this.app.sfx('ui_back');
        this.onBack();
        return;
      }
      if (action === 'aux') {
        const s = this.stages[Math.floor(Math.random() * this.stages.length)]!;
        this.onPick(s.id);
        return;
      }
    }
    this.list.pointer(this.app.input.pointer);
  }

  draw(g: CanvasRenderingContext2D): void {
    backdrop(g, this.app.time);
    title(g, 'SELECT STAGE');
    panel(g, 6, 40, 162, 140);
    this.list.draw(g, this.app.time);
    const s = this.stages[this.list.index];
    if (!s) return;
    const px = 176;
    const py = 40;
    const pw = VW - px - 8;
    const ph = 112;
    panel(g, px - 2, py - 2, pw + 4, ph + 4, UI.accent);
    g.save();
    g.beginPath();
    g.rect(px, py, pw, ph);
    g.clip();
    g.translate(px, py - 50);
    g.scale(0.6, 0.6);
    const layout = s.layouts[s.initialLayout]!;
    const t = this.app.time;
    const camX = (layout.width - VW) / 2 + Math.sin(t * 0.4) * 40;
    this.preview.draw(g, s, s.initialLayout, camX, 0, t, true, false);
    g.restore();
    drawText(g, s.name, px, py + ph + 6, { color: UI.accent });
    wrapText(s.description || '', pw).slice(0, 2).forEach((l, i) => drawText(g, l, px, py + ph + 16 + i * 9, { color: UI.dim }));
    drawText(g, `Areas: ${s.layouts.map((l) => l.name).join(' > ')}`, px, py + ph + 35, { color: UI.info });
    hint(g, 'Confirm: pick   U: random   Back: return');
  }
}
