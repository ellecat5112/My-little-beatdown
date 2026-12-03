/**
 * Dialogue (story beats / arcade rival callouts) and Results scenes.
 */
import type { TrackId } from '../../engine/audio/audioManager';
import type { Beat } from '../../engine/modes/gameModeController';
import type { RewardLine } from '../../engine/economy/economy';
import { drawText, wrapText } from '../../engine/render/font';
import { VH, VW } from '../../engine/render/screen';
import type { App, Scene } from '../app';
import { backdrop, hint, MenuList, panel, title, UI, type MenuItem } from '../ui/widgets';

export class DialogueScene implements Scene {
  music: TrackId = 'select';
  private index = 0;
  private chars = 0;

  constructor(private readonly app: App, private readonly heading: string, private readonly beats: Beat[], private readonly onDone: () => void) {}

  update(): void {
    const beat = this.beats[this.index];
    if (!beat) return;
    this.chars = Math.min(beat.text.length, this.chars + 1);
    const advance = this.app.actions.some((a) => a.action === 'confirm' || a.action === 'start') || this.app.input.pointer.clicked;
    const skip = this.app.actions.some((a) => a.action === 'back');
    if (skip) {
      this.onDone();
      return;
    }
    if (!advance) return;
    if (this.chars < beat.text.length) {
      this.chars = beat.text.length;
      return;
    }
    this.app.sfx('ui_move');
    this.index++;
    this.chars = 0;
    if (this.index >= this.beats.length) this.onDone();
  }

  draw(g: CanvasRenderingContext2D): void {
    backdrop(g, this.app.time, '#14304a');
    title(g, this.heading.toUpperCase());
    const beat = this.beats[Math.min(this.index, this.beats.length - 1)];
    if (!beat) return;
    // Portrait: the speaking character if it exists in the registry.
    const speakerId = [...this.app.svc.registry.characters.values()].find((c) => beat.speaker.toLowerCase().includes(c.name.toLowerCase()));
    if (speakerId) {
      const ash = beat.speaker.toLowerCase().startsWith('ash');
      const pal = ash ? speakerId.palettes.find((p) => p.id === 'ash')?.id ?? speakerId.palettes[0]!.id : speakerId.palettes[0]!.id;
      const img = this.app.sprites.get(speakerId, Math.floor(this.app.time * 2) % 2 ? 'idle1' : 'idle0', { kind: 'palette', id: pal });
      if (img) {
        g.imageSmoothingEnabled = false;
        g.drawImage(img, 40, 50, 96, 96);
      }
    }
    panel(g, 16, 140, VW - 32, 56, UI.accent);
    drawText(g, beat.speaker, 24, 145, { color: UI.accent });
    const lines = wrapText(beat.text.slice(0, this.chars), VW - 52);
    lines.slice(0, 4).forEach((l, i) => drawText(g, l, 24, 156 + i * 9, { color: UI.text }));
    if (this.chars >= beat.text.length && Math.floor(this.app.time * 3) % 2 === 0) drawText(g, 'v', VW - 26, 186, { color: UI.accent });
    hint(g, `Confirm: next   Back: skip   ${this.index + 1}/${this.beats.length}`);
  }
}

export interface ResultsOptions {
  title: string;
  won: boolean;
  lines: RewardLine[];
  total: number;
  extra: string[];
  replayName: string | null;
  items: MenuItem[];
}

export class ResultsScene implements Scene {
  music: TrackId = 'results';
  private readonly list: MenuList;
  private reveal = 0;

  constructor(private readonly app: App, private readonly o: ResultsOptions) {
    this.list = new MenuList(o.items, VW / 2 - 80, 150, 160, 5, app.menuSounds);
  }

  update(): void {
    this.reveal++;
    if (this.reveal % 12 === 0 && this.reveal / 12 <= this.o.lines.length) this.app.sfx('coin');
    for (const { action } of this.app.actions) this.list.handle(action);
    this.list.pointer(this.app.input.pointer);
  }

  draw(g: CanvasRenderingContext2D): void {
    backdrop(g, this.app.time, this.o.won ? '#4a3a10' : '#2a1030');
    drawText(g, this.o.title, VW / 2, 12, { color: this.o.won ? UI.accent : UI.bad, scale: 3, align: 'center' });
    const eco = this.app.svc.economy;
    panel(g, VW / 2 - 110, 40, 220, 104);
    let y = 45;
    const shown = Math.min(this.o.lines.length, Math.floor(this.reveal / 12));
    this.o.lines.slice(0, shown).forEach((l) => {
      drawText(g, l.label, VW / 2 - 104, y, { color: UI.text });
      drawText(g, `+${l.amount}`, VW / 2 + 104, y, { color: '#ffe066', align: 'right' });
      y += 9;
    });
    if (shown >= this.o.lines.length) {
      g.fillStyle = UI.line;
      g.fillRect(VW / 2 - 104, y, 208, 1);
      y += 3;
      drawText(g, this.o.lines.length ? 'TOTAL' : 'No payout (training / CPU-only / net test)', VW / 2 - 104, y, { color: UI.accent });
      if (this.o.lines.length) drawText(g, `+${this.o.total} ${eco.currencyName}`, VW / 2 + 104, y, { color: '#ffe066', align: 'right' });
      y += 10;
      for (const e of this.o.extra) {
        drawText(g, e, VW / 2 - 104, y, { color: UI.good });
        y += 9;
      }
      drawText(g, `Balance: ${eco.balance}`, VW / 2 - 104, 132, { color: UI.dim });
      if (this.o.replayName) drawText(g, 'Replay saved', VW / 2 + 104, 132, { color: UI.info, align: 'right' });
    }
    this.list.draw(g, this.app.time);
    hint(g, 'Replays are stored in your user data folder (replays/)');
    void VH;
  }
}
