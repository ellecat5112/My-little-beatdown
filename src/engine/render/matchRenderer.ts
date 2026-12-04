/**
 * Match renderer: camera, parallax stage, hazards/props, fighters (palettes,
 * Awakening palettes, hit-flash silhouettes, afterimage trails, auras),
 * projectiles, particles and the HUD. Reads the world state; never writes it.
 */
import { fpToPx } from '../core/fixed';
import { CS, PHASE, MOVE_BASE, MOVE_KIND, type CBox, type CFrame, type CompiledCharacter, type FighterState, type MatchContext, type WorldState } from '../sim/types';
import { DEFAULT_HUD_THEME, type HudTheme } from './hudTheme';
import { drawText, textWidth } from './font';
import { VH, VW } from './screen';
import { SpriteBank } from './sprites';
import type { HazardSpritesJson } from '../data/schema';
import { StageRenderer } from './stageRenderer';
import { CINEMATICS, type CineEnv, type Cinematic, type FighterFx } from './cinematics';
import type { SheetSpriteJson } from '../data/schema';
import type { VfxManager } from './vfx';

export interface Camera {
  /** Left edge in stage coordinates (stage centered at 0). */
  left: number;
  /** Vertical offset (<= 0 when the camera rises). */
  yOff: number;
  groundY: number;
}

interface Ghost {
  x: number;
  y: number;
  sprite: string;
  facing: number;
  pivotX: number;
  pivotY: number;
  life: number;
}

export interface HudExtras {
  names: string[];
  paletteIds: string[];
  holidayBanner: { text: string; color: string } | null;
  trainingLines: string[] | null;
  /** Per-slot input history lines (empty = hidden). */
  inputHistory: string[][];
  advantageMarks: number[];
  modeLabel: string;
}

/**
 * Run cutscene drawing so a bug in one never takes the match down: the
 * canvas state is restored and the error is logged once per message.
 */
const cineErrors = new Set<string>();
function safeCine(fn: () => void, g: CanvasRenderingContext2D): void {
  g.save();
  try {
    fn();
  } catch (err) {
    const msg = String((err as Error)?.message ?? err);
    if (!cineErrors.has(msg)) {
      cineErrors.add(msg);
      console.error('cutscene error:', err);
    }
  } finally {
    g.restore();
  }
}

export class MatchRenderer {
  readonly stage = new StageRenderer();
  readonly cam: Camera = { left: -VW / 2, yOff: 0, groundY: 196 };
  private ghosts: Ghost[][] = [];
  /** Awakened bodies (a copy of the character with another sprite prefix). */
  private forms = new WeakMap<CompiledCharacter, CompiledCharacter>();
  private hpTrail: number[] = [];
  private lastLayout = -1;
  private timeSec = 0;
  animatedParallax = true;
  /** HUD colors (accessibility: colorblind palettes, high contrast). */
  theme: HudTheme = DEFAULT_HUD_THEME;
  /** Camera zoom (1 = normal) and the stage point it pushes in on. */
  private zoom = 1;
  private zoomFocus: [number, number] = [0, -30];
  /** Per-slot cutscene frame last seen (one-shot effects fire once). */
  private cineSeen = new Map<number, { state: number; t: number }>();
  /** Cutscene changes to how fighters are drawn this frame, by slot. */
  private fighterFx = new Map<number, FighterFx>();
  private letterbox = 0;

  constructor(private readonly vfx: VfxManager, readonly sprites: SpriteBank = new SpriteBank()) {}

  reset(): void {
    this.ghosts = [];
    this.hpTrail = [];
    this.lastLayout = -1;
    this.cam.left = -VW / 2;
    this.zoom = 1;
    this.cineSeen.clear();
    this.fighterFx.clear();
    this.letterbox = 0;
  }

  private frameOf(ctx: MatchContext, f: FighterState): CFrame {
    const anim = ctx.chars[f.slot]!.anims[f.anim]!;
    return anim.frames[Math.min(f.animFrame, anim.frames.length - 1)]!;
  }

  /** Who a fighter's camera/cutscene is about: the held victim, else the nearest opponent. */
  private targetOf(w: WorldState, f: FighterState): FighterState | null {
    const held = w.fighters.find((d) => d.state === CS.THROWN && d.throwBy === f.slot);
    if (held) return held;
    let best: FighterState | null = null;
    for (const d of w.fighters) {
      if (d.team === f.team || d.benched || d.koFlag) continue;
      if (!best || Math.abs(d.x - f.x) < Math.abs(best.x - f.x)) best = d;
    }
    return best;
  }

  /** Active cutscenes this frame. */
  private cinematics(ctx: MatchContext, w: WorldState, timeSec: number, g: CanvasRenderingContext2D, paletteIds: string[] = []): Array<{ cine: Cinematic; env: CineEnv }> {
    const out: Array<{ cine: Cinematic; env: CineEnv }> = [];
    for (const f of w.fighters) {
      if (f.benched || f.state < MOVE_BASE) {
        this.cineSeen.delete(f.slot);
        continue;
      }
      const c = ctx.chars[f.slot]!;
      const sd = c.states[f.state - MOVE_BASE]!;
      const cine = sd.cinematic ? CINEMATICS[sd.cinematic] : undefined;
      if (!cine) {
        this.cineSeen.delete(f.slot);
        continue;
      }
      const seen = this.cineSeen.get(f.slot);
      const last = seen && seen.state === f.state && seen.t <= f.stateFrame ? seen.t : -1;
      const t = f.stateFrame;
      this.cineSeen.set(f.slot, { state: f.state, t });
      const fr = this.frameOf(ctx, f);
      const anchors = (c.sprite as SheetSpriteJson).anchors;
      const horn = anchors?.horn ?? [18, -50];
      const box = (b: CBox): [number, number, number, number] => {
        const x0 = fpToPx(f.x) + (f.facing > 0 ? fpToPx(b.x) : -fpToPx(b.x + b.w));
        const y0 = fpToPx(f.y) + fpToPx(b.y);
        return [x0, y0, x0 + fpToPx(b.w), y0 + fpToPx(b.h)];
      };
      const env: CineEnv = {
        g,
        sx: (x) => this.sx(x),
        sy: (y) => this.sy(y),
        sprites: this.sprites,
        vfx: this.vfx,
        self: f,
        char: c,
        target: this.targetOf(w, f),
        t,
        time: timeSec,
        frameIndex: f.animFrame,
        at: (n) => last < n && t >= n,
        params: sd.cineParams ?? {},
        hold: sd.throwDef?.holdFrames || 120,
        palette: f.awakened !== 0 && c.awakening ? c.awakening.palette : paletteIds[f.slot] ?? 'default',
        horn: () => [fpToPx(f.x) + f.facing * horn[0]!, fpToPx(f.y) + horn[1]!],
        hitBoxes: () => fr.hit.map(box),
      };
      out.push({ cine, env });
    }
    return out;
  }

  /** Zoom target from the frame data of whoever is mid-cinematic. */
  private updateZoom(ctx: MatchContext, w: WorldState): void {
    let want = 1;
    let focus: [number, number] | null = null;
    for (const f of w.fighters) {
      if (f.benched) continue;
      const fr = this.frameOf(ctx, f);
      if (fr.camZoom <= 0) continue;
      want = fr.camZoom / 1000;
      const me: [number, number] = [fpToPx(f.x), fpToPx(f.y) - 26];
      const tg = this.targetOf(w, f);
      const them: [number, number] = tg ? [fpToPx(tg.x), fpToPx(tg.y) - 26] : me;
      focus = fr.camFocus === 1 ? them : fr.camFocus === 2 ? [(me[0] + them[0]) / 2, (me[1] + them[1]) / 2] : me;
      if (w.superFreezeOwner === f.slot) break;
    }
    want = Math.max(1, want);
    this.zoom += (want - this.zoom) * (want > this.zoom ? 0.18 : 0.12);
    if (Math.abs(want - this.zoom) < 0.005) this.zoom = want;
    if (focus) {
      this.zoomFocus[0] += (focus[0] - this.zoomFocus[0]) * 0.2;
      this.zoomFocus[1] += (focus[1] - this.zoomFocus[1]) * 0.2;
    }
  }

  private updateCamera(ctx: MatchContext, w: WorldState): void {
    const layout = ctx.stage.layouts[w.stage.layout]!;
    this.cam.groundY = layout.groundY;
    const shown = w.fighters.filter((f) => !f.benched);
    const live = shown.filter((f) => !f.koFlag || w.phase !== PHASE.FIGHT);
    const xs = (live.length ? live : shown).map((f) => fpToPx(f.x));
    const center = (Math.min(...xs) + Math.max(...xs)) / 2;
    const half = layout.width / 2;
    let target = center - VW / 2;
    target = Math.max(-half, Math.min(half - VW, target));
    if (this.lastLayout !== w.stage.layout) {
      this.cam.left = target;
      this.lastLayout = w.stage.layout;
    } else {
      this.cam.left += (target - this.cam.left) * 0.25;
      if (Math.abs(target - this.cam.left) < 0.5) this.cam.left = target;
    }
    const top = Math.min(...shown.map((f) => fpToPx(f.y)));
    const yTarget = Math.min(0, top + 120);
    this.cam.yOff += (yTarget - this.cam.yOff) * 0.2;
  }

  /** Screen position of a stage-space point. */
  sx(x: number): number {
    return Math.round(x - this.cam.left);
  }
  sy(y: number): number {
    return Math.round(this.cam.groundY + y - this.cam.yOff);
  }

  draw(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, extras: HudExtras, dtSec: number): void {
    this.timeSec += dtSec;
    this.updateCamera(ctx, w);
    this.updateZoom(ctx, w);
    const shakeX = this.vfx.shakeX;
    const shakeY = this.vfx.shakeY;
    g.save();
    g.translate(shakeX, shakeY);
    if (this.zoom > 1.001) {
      // Push in on the focus point, drifting it towards the middle of the screen.
      const fx = this.sx(this.zoomFocus[0]);
      const fy = this.sy(this.zoomFocus[1]);
      const pull = Math.min(1, (this.zoom - 1) * 1.5);
      g.translate(fx + (VW / 2 - fx) * pull, fy + (VH * 0.55 - fy) * pull);
      g.scale(this.zoom, this.zoom);
      g.translate(-fx, -fy);
    }
    const cines = this.cinematics(ctx, w, this.timeSec, g, extras.paletteIds);
    this.fighterFx.clear();
    for (const { cine, env } of cines) {
      safeCine(() => {
        const sq = cine.squash?.(env);
        const vfx = cine.victim ? cine.victim(env) : sq ? { squash: sq } : null;
        if (vfx && env.target) this.fighterFx.set(env.target.slot, vfx);
        const mine = cine.self?.(env);
        if (mine) this.fighterFx.set(env.self.slot, mine);
      }, g);
    }
    // Stage renderer expects the camera's left edge measured from the left wall.
    const stageLeftEdgeX = Math.round(this.cam.left + ctx.stage.layouts[w.stage.layout]!.width / 2);
    this.stage.draw(g, ctx.stage, w.stage.layout, stageLeftEdgeX, this.cam.yOff, this.timeSec, this.animatedParallax, false);

    // Super-freeze / Awakening darken
    if (this.vfx.superDarken > 0 || w.superFreeze > 0) {
      g.fillStyle = 'rgba(8,4,20,0.55)';
      g.fillRect(-8, -8, VW + 16, VH + 16);
    }

    this.drawStageObjects(g, ctx, w);
    for (const { cine, env } of cines) safeCine(() => cine.back?.(env), g);
    // Fighters: draw the one currently attacking last so it sits on top.
    const order = w.fighters.filter((f) => !f.benched).sort((a, b) => (a.state >= MOVE_BASE ? 1 : 0) - (b.state >= MOVE_BASE ? 1 : 0));
    for (const f of order) this.drawFighter(g, ctx, w, f, extras.paletteIds[f.slot] ?? 'default');
    for (const f of order) this.drawSwing(g, ctx, w, f, extras.paletteIds[f.slot] ?? 'default');
    this.drawProjectiles(g, ctx, w, extras.paletteIds);
    for (const { cine, env } of cines) safeCine(() => cine.front?.(env), g);
    for (const f of order) this.drawTelegraph(g, ctx, w, f);
    this.vfx.draw(g, this.cam.left, this.cam.yOff - this.cam.groundY);
    this.stage.draw(g, ctx.stage, w.stage.layout, stageLeftEdgeX, this.cam.yOff, this.timeSec, this.animatedParallax, true);
    g.restore();

    // Letterbox bars slide in for cutscenes.
    const bars = cines.some((c) => c.cine.letterbox);
    this.letterbox += ((bars ? 1 : 0) - this.letterbox) * 0.2;
    if (this.letterbox > 0.02) {
      const hgt = Math.round(this.letterbox * 22);
      g.fillStyle = '#000000';
      g.fillRect(0, 0, VW, hgt);
      g.fillRect(0, VH - hgt, VW, hgt);
    }

    if (w.stage.transitionTimer > 0) this.drawTransition(g, ctx, w);
    if (this.vfx.screenFlash > 0) {
      g.globalAlpha = Math.min(0.85, this.vfx.screenFlash / 12);
      g.fillStyle = this.vfx.screenFlashColor;
      g.fillRect(0, 0, VW, VH);
      g.globalAlpha = 1;
    }
    if (this.letterbox < 0.5) this.drawHud(g, ctx, w, extras);
  }

  /**
   * Swing smear: a crescent of light along the reach of a physical attack
   * while its hit boxes are out, so hooves and headbutts read as fast,
   * heavy swings rather than poses.
   */
  private drawSwing(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, f: FighterState, paletteId: string): void {
    if (f.state < MOVE_BASE || f.hitstop > 0 && f.landed === 0) return;
    const c = ctx.chars[f.slot]!;
    const sd = c.states[f.state - MOVE_BASE]!;
    if (sd.cinematic || (sd.kind !== MOVE_KIND.normal && sd.kind !== MOVE_KIND.command && sd.kind !== MOVE_KIND.special)) return;
    const fr = this.frameOf(ctx, f);
    if (fr.hit.length === 0) return;
    const pal = f.awakened !== 0 && c.awakening ? c.awakening.palette : paletteId;
    const accent = this.sprites.accent(c, pal);
    const cx = this.sx(fpToPx(f.x));
    const cy = this.sy(fpToPx(f.y) - 22);
    for (const b of fr.hit) {
      const bx1 = fpToPx(b.x + b.w);
      const by0 = fpToPx(b.y) + 22;
      const by1 = fpToPx(b.y + b.h) + 22;
      if (bx1 < 4) continue;
      const R = Math.min(60, Math.hypot(bx1, (by0 + by1) / 2) + 2);
      if (R < 10) continue;
      // Angles (screen: y down). Sweep from behind/above the box to its far edge.
      const aTop = Math.atan2(by0, bx1);
      const aBot = Math.atan2(by1, bx1);
      const low = by0 > 6;
      const a0 = low ? aBot + 0.9 : aTop - 0.9;
      const a1 = low ? aTop : aBot;
      const from = Math.min(a0, a1);
      const to = Math.max(a0, a1);
      const flip = f.facing < 0;
      const ang = (a: number) => (flip ? Math.PI - a : a);
      const fade = 0.75 - 0.25 * ((w.frame >> 1) % 2);
      g.save();
      g.globalAlpha = fade;
      g.fillStyle = accent;
      g.beginPath();
      g.arc(cx, cy, R, ang(from), ang(to), flip);
      g.arc(cx, cy, R - 5, ang(to), ang(from), !flip);
      g.closePath();
      g.fill();
      g.globalAlpha = Math.min(1, fade + 0.2);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(cx, cy, R, ang(from + (to - from) * 0.35), ang(to), flip);
      g.stroke();
      g.restore();
    }
  }

  /** Red range warning (e.g. a cinematic grab's reach). */
  private drawTelegraph(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, f: FighterState): void {
    if (f.benched || f.state < MOVE_BASE) return;
    const fr = this.frameOf(ctx, f);
    if (fr.telegraph.length === 0) return;
    const pulse = 0.25 + 0.15 * Math.sin(this.timeSec * 18);
    for (const b of fr.telegraph) {
      const x0 = fpToPx(f.x) + (f.facing > 0 ? fpToPx(b.x) : -fpToPx(b.x + b.w));
      const y0 = fpToPx(f.y) + fpToPx(b.y);
      const sx = this.sx(x0);
      const sy = this.sy(y0);
      const bw = fpToPx(b.w);
      const bh = fpToPx(b.h);
      g.globalAlpha = pulse;
      g.fillStyle = '#ff2030';
      g.fillRect(sx, sy, bw, bh);
      g.globalAlpha = 0.95;
      g.strokeStyle = '#ff3040';
      g.lineWidth = 1;
      g.strokeRect(sx + 0.5, sy + 0.5, bw - 1, bh - 1);
      // Corner brackets
      g.fillStyle = '#ffffff';
      for (const [px, py] of [[sx, sy], [sx + bw - 4, sy], [sx, sy + bh - 1], [sx + bw - 4, sy + bh - 1]] as const) g.fillRect(px, py, 4, 1);
      for (const [px, py] of [[sx, sy], [sx + bw - 1, sy], [sx, sy + bh - 4], [sx + bw - 1, sy + bh - 4]] as const) g.fillRect(px, py, 1, 4);
      g.globalAlpha = 1;
      if (w.frame % 16 < 10) drawText(g, 'RANGE', sx + (bw >> 1), sy - 9, { color: '#ff5060', align: 'center' });
    }
    g.globalAlpha = 1;
  }

  private drawStageObjects(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState): void {
    const layout = ctx.stage.layouts[w.stage.layout]!;
    layout.hazards.forEach((h, i) => {
      const st = w.stage.hazards[i]!;
      const x = this.sx(fpToPx(h.x));
      const gy = this.sy(0);
      if (h.sprites) {
        this.drawHazardSprite(g, h.sprites, st.phase, x, gy, h.color);
        return;
      }
      // Vent base
      g.fillStyle = '#2a2a30';
      g.fillRect(x - 8, gy - 3, 16, 3);
      g.fillStyle = '#4a4a54';
      g.fillRect(x - 6, gy - 3, 12, 1);
      if (st.phase === 1) {
        const blink = Math.floor(this.timeSec * 10) % 2 === 0;
        if (blink) {
          g.fillStyle = h.color;
          g.globalAlpha = 0.35;
          g.fillRect(x + fpToPx(h.box.x), gy + fpToPx(h.box.y), fpToPx(h.box.w), fpToPx(h.box.h));
          g.globalAlpha = 1;
          drawText(g, '!', x, gy - 12, { color: '#ffe066', align: 'center' });
        }
      } else if (st.phase === 2) {
        const bx = x + fpToPx(h.box.x);
        const by = gy + fpToPx(h.box.y);
        const bw = fpToPx(h.box.w);
        const bh = fpToPx(h.box.h);
        for (let yy = 0; yy < bh; yy += 2) {
          const wob = Math.round(Math.sin(this.timeSec * 30 + yy * 0.4) * 2);
          g.fillStyle = yy % 4 === 0 ? '#ffffff' : h.color;
          g.globalAlpha = 0.85;
          g.fillRect(bx + wob + 2, by + yy, bw - 4, 2);
        }
        g.globalAlpha = 1;
      }
    });
    layout.interactables.forEach((p, i) => {
      const st = w.stage.props[i]!;
      if (st.hp <= 0) return;
      const x = this.sx(fpToPx(st.x));
      const y = this.sy(fpToPx(st.y));
      const bx = x + fpToPx(p.box.x);
      const by = y + fpToPx(p.box.y);
      const bw = fpToPx(p.box.w);
      const bh = fpToPx(p.box.h);
      const art = p.look !== 'block' ? this.sprites.cell('equestria', `prop.${p.look}`) : null;
      if (art) {
        // Sheet art, bottom-centred on the hit box; the cake's candle still flickers.
        const cx = Math.round(bx + bw / 2);
        g.drawImage(art.img, cx - art.px, by + bh - art.py);
        if (p.look === 'cake') {
          g.fillStyle = Math.floor(this.timeSec * 8) % 2 ? '#ffe066' : '#ff9a2a';
          g.fillRect(cx, by + bh - art.py - 1, 1, 2);
        }
      } else if (p.look !== 'block') {
        drawProp(g, p.look, bx, by, bw, bh, p.color, this.timeSec);
      } else {
        g.fillStyle = '#000000';
        g.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        g.fillStyle = p.color;
        g.fillRect(bx, by, bw, bh);
        if (p.action === 'throw') {
          g.fillStyle = 'rgba(0,0,0,0.3)';
          g.fillRect(bx, by + Math.floor(bh / 2), bw, 1);
          g.fillRect(bx + Math.floor(bw / 2), by, 1, bh);
        } else if (p.action === 'vault') {
          g.fillStyle = '#c8c8d0';
          for (let yy = by; yy < by + bh; yy += 3) g.fillRect(bx + 1, yy, 2, 2);
        } else {
          g.fillStyle = '#9aa0b0';
          g.fillRect(bx, by, bw, 2);
        }
      }
      // Interact prompt
      if (st.thrownBy < 0) {
        const zl = fpToPx(p.x + p.zone.x);
        const zr = zl + fpToPx(p.zone.w);
        if (w.fighters.some((f) => !f.benched && fpToPx(f.x) >= zl && fpToPx(f.x) <= zr && f.grounded)) {
          drawText(g, p.meterCost > 0 ? `I ${p.meterCost / 1000}B` : 'I', x, by - 10, { color: '#ffe066', align: 'center' });
        }
      }
    });
  }

  private drawHazardSprite(g: CanvasRenderingContext2D, sp: HazardSpritesJson, phase: number, x: number, gy: number, color: string): void {
    const list = phase === 2 ? sp.active ?? sp.warn ?? sp.idle : phase === 1 ? sp.warn ?? sp.idle : sp.idle;
    if (!list.length) return;
    const name = list[Math.floor(this.timeSec * (phase === 2 ? 14 : 6)) % list.length]!;
    const cell = this.sprites.cell(sp.atlas, name);
    if (!cell) return;
    const bob = phase === 0 ? Math.round(Math.sin(this.timeSec * 4) * (sp.bob ?? 0)) : 0;
    const shake = phase === 1 ? (Math.floor(this.timeSec * 20) % 2 ? 1 : -1) : 0;
    const y = gy - (phase === 2 ? sp.activeY ?? sp.y ?? 0 : sp.y ?? 0) + bob;
    if (phase === 1 && Math.floor(this.timeSec * 10) % 2 === 0) {
      g.fillStyle = color;
      g.globalAlpha = 0.35;
      g.fillRect(x - cell.px - 2, y - cell.py - 2, cell.img.width + 4, cell.img.height + 4);
      g.globalAlpha = 1;
      drawText(g, '!', x, y - cell.py - 12, { color: '#ffe066', align: 'center' });
    }
    g.drawImage(cell.img, Math.round(x - cell.px + shake), Math.round(y - cell.py));
  }

  /** The character as drawn right now: an awakening with its own body swaps the sprite prefix. */
  private formOf(c: CompiledCharacter, f: FighterState): CompiledCharacter {
    const pre = f.awakened !== 0 ? c.awakening?.spritePrefix : '';
    if (!pre || c.sprite.type !== 'sheet') return c;
    let form = this.forms.get(c);
    if (!form) {
      form = { ...c, id: `${c.id}#awake`, sprite: { ...c.sprite, prefix: pre } };
      this.forms.set(c, form);
    }
    return form;
  }

  private drawFighter(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, f: FighterState, paletteId: string): void {
    const c = this.formOf(ctx.chars[f.slot]!, f);
    const anim = c.anims[f.anim]!;
    const fr = anim.frames[Math.min(f.animFrame, anim.frames.length - 1)]!;
    if (f.state === CS.TRANSITION) return;
    const fx = this.fighterFx.get(f.slot);
    if (fx?.hide) return;
    const px = fpToPx(f.x) + (fx?.dx ?? 0);
    const py = fpToPx(f.y) + (fx?.dy ?? 0);
    const awakened = f.awakened !== 0 && !!c.awakening;
    const pal = awakened ? c.awakening!.palette : paletteId;
    const ghosts = (this.ghosts[f.slot] ??= []);
    const sd = f.state >= MOVE_BASE ? c.states[f.state - MOVE_BASE] : null;
    const launched = f.hitstun > 0 && !f.grounded && Math.abs(f.vx) + Math.abs(f.vy) > 3 << 8;
    const trailing =
      this.vfx.settings.afterimages && !fx?.rot && !fx?.squash && (sd?.afterimage || launched || f.state === CS.DASH || f.state === CS.AIRDASH || f.state === CS.BACKDASH || (awakened && f.state >= MOVE_BASE));
    if (trailing && w.frame % 2 === 0) {
      const [gpx, gpy] = this.sprites.framePivot(c, fr);
      ghosts.push({ x: px, y: py, sprite: fr.sprite, facing: f.facing, pivotX: gpx, pivotY: gpy, life: 10 });
      if (ghosts.length > 5) ghosts.shift();
    }
    const tint = launched ? '#ffffff' : awakened ? c.awakening!.auraColor : '#7ab8ff';
    for (const gh of ghosts) {
      gh.life--;
      const img = this.sprites.get(c, gh.sprite, { kind: 'tint', color: tint, alpha: 0.55 });
      if (img && gh.life > 0) {
        g.globalAlpha = gh.life / 14;
        this.blit(g, img, gh.x, gh.y, gh.facing, gh.pivotX, gh.pivotY, 0, 0);
      }
    }
    g.globalAlpha = 1;
    this.ghosts[f.slot] = ghosts.filter((gh) => gh.life > 0);

    if (awakened) this.vfx.aura(px, py, c.awakening!.auraColor);

    // Shadow
    g.fillStyle = 'rgba(0,0,0,0.35)';
    const shw = Math.max(6, 14 + Math.round(py / 8));
    g.fillRect(this.sx(px) - (shw >> 1), this.sy(0) - 1, shw, 2);

    const flashing = this.vfx.flash.has(f.slot);
    const invulnBlink = f.invuln > 0 && f.state !== CS.WAKEUP && w.frame % 4 < 2;
    const img = this.sprites.get(c, fr.sprite, flashing ? { kind: 'flash' } : { kind: 'palette', id: pal });
    if (!img) return;
    if (invulnBlink) g.globalAlpha = 0.6;
    const shakeX = f.hitstop > 0 && (f.hitstun > 0 || f.blockstun > 0) ? (w.frame % 2 ? 1 : -1) : 0;
    const [pvx, pvy] = this.sprites.framePivot(c, fr);
    let sq = fx?.squash;
    const grow = awakened ? c.awakening!.bodyScale : null;
    if (grow) {
      // Grow into the new body over the first 24 frames (a timed awakening counts down).
      const t = f.awakened < 0 ? 1 : Math.max(0, Math.min(1, (c.awakening!.duration - f.awakened) / 24));
      const k = 1 - (1 - t) * (1 - t);
      const gx = 1 + (grow[0] - 1) * k;
      const gy = 1 + (grow[1] - 1) * k;
      sq = sq ? [sq[0] * gx, sq[1] * gy] : [gx, gy];
    }
    const xform = !!(sq || fx?.rot);
    if (xform) {
      const ox = this.sx(px);
      const oy = this.sy(py);
      g.save();
      g.translate(ox, oy);
      if (fx?.rot) g.rotate(fx.rot);
      if (sq) g.scale(sq[0], sq[1]);
      g.translate(-ox, -oy);
    }
    if (fx?.alpha !== undefined) g.globalAlpha = Math.max(0, Math.min(1, fx.alpha));
    this.blit(g, img, px, py, f.facing, pvx, pvy, fr.offX + shakeX, fr.offY);
    if (c.mimicOf && !flashing) {
      // A mimic is a copy with a violet shimmer running over it.
      const over = this.sprites.get(c, fr.sprite, { kind: 'tint', color: '#9a50ff', alpha: 1 });
      if (over) {
        const a = g.globalAlpha;
        g.globalAlpha = a * (0.28 + 0.12 * Math.sin(this.timeSec * 5));
        this.blit(g, over, px, py, f.facing, pvx, pvy, fr.offX + shakeX, fr.offY);
        g.globalAlpha = a;
      }
    }
    if (fx?.tint && (fx.tintAlpha ?? 1) > 0) {
      const over = this.sprites.get(c, fr.sprite, { kind: 'tint', color: fx.tint, alpha: 1 });
      if (over) {
        g.globalAlpha = Math.min(1, fx.tintAlpha ?? 1) * (fx.alpha ?? 1);
        this.blit(g, over, px, py, f.facing, pvx, pvy, fr.offX + shakeX, fr.offY);
      }
    }
    if (xform) g.restore();
    g.globalAlpha = 1;
    if (awakened && c.awakening!.look && !xform) this.drawAwakenLook(g, c, f, px, py);
  }

  /** Awakening extras: a sharp jawline at the head anchor and a caption floating over the head now and then. */
  private drawAwakenLook(g: CanvasRenderingContext2D, c: CompiledCharacter, f: FighterState, px: number, py: number): void {
    const look = c.awakening!.look!;
    const head = (c.sprite.type === 'sheet' && c.sprite.anchors?.head) || [12, -34];
    const hx = px + f.facing * head[0]!;
    const hy = py + head[1]!;
    if (look.jaw && f.state < MOVE_BASE && f.hitstun === 0) {
      g.strokeStyle = look.jaw;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(this.sx(hx - f.facing * 5) + 0.5, this.sy(hy + 5) + 0.5);
      g.lineTo(this.sx(hx + f.facing * 3) + 0.5, this.sy(hy + 9) + 0.5);
      g.lineTo(this.sx(hx + f.facing * 8) + 0.5, this.sy(hy + 6) + 0.5);
      g.stroke();
    }
    const cyc = (c.awakening!.duration > 0 ? Math.abs(c.awakening!.duration - f.awakened) : Math.floor(this.timeSec * 60)) % 150;
    if (look.text && cyc < 70) {
      const rise = cyc / 70;
      g.globalAlpha = Math.min(1, (1 - rise) * 3);
      drawText(g, look.text, this.sx(px), this.sy(py - 52 - rise * 10), { color: look.textColor, align: 'center' });
      g.globalAlpha = 1;
    }
  }

  private blit(g: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, facing: number, pivotX: number, pivotY: number, offX: number, offY: number): void {
    const sx = this.sx(x);
    const sy = this.sy(y);
    if (facing >= 0) {
      g.drawImage(img, sx - pivotX + offX, sy - pivotY + offY);
    } else {
      g.save();
      g.translate(sx, 0);
      g.scale(-1, 1);
      g.drawImage(img, -pivotX + offX, sy - pivotY + offY);
      g.restore();
    }
  }

  private drawProjectiles(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, paletteIds: string[]): void {
    for (const p of w.projectiles) {
      const owner = w.fighters[p.owner]!;
      const c: CompiledCharacter = ctx.chars[p.owner]!;
      const def = c.projectiles[p.def]!;
      const anim = c.anims[def.anim]!;
      let t = p.animTick % anim.length;
      let fr = anim.frames[0]!;
      for (const f of anim.frames) {
        if (t < f.ticks) {
          fr = f;
          break;
        }
        t -= f.ticks;
      }
      const pal = owner.awakened !== 0 && c.awakening ? c.awakening.palette : paletteIds[p.owner] ?? 'default';
      const img = this.sprites.get(c, fr.sprite, { kind: 'palette', id: pal });
      const pivot = this.sprites.framePivot(c, fr);
      const x = fpToPx(p.x);
      const y = fpToPx(p.y);
      if (def.look) {
        // Glow behind the sprite: a pulsing halo (orbs) or a twinkling star.
        const accent = this.sprites.accent(c, pal);
        const cx = this.sx(x);
        const cy = this.sy(y);
        const pulse = Math.sin((p.animTick + p.id * 7) * 0.4);
        g.globalAlpha = 0.45;
        g.fillStyle = accent;
        g.beginPath();
        g.arc(cx + 0.5, cy + 0.5, (def.look === 'orb' ? 9 : 6) + pulse * 1.5, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
        if (def.look === 'star') {
          g.fillStyle = '#ffffff';
          const r = 5 + Math.round(pulse * 2);
          g.fillRect(cx - r, cy, r * 2 + 1, 1);
          g.fillRect(cx, cy - r, 1, r * 2 + 1);
        }
      }
      if (img) this.blit(g, img, x, y, p.facing, pivot[0], pivot[1], 0, 0);
      if (def.trail) {
        this.vfx.trail(x - p.facing * 6, y, this.sprites.accent(c, pal));
      }
    }
  }

  private drawTransition(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState): void {
    const s = w.stage;
    const target = ctx.stage.layouts[s.transitionTarget];
    const t = s.transitionTimer;
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(0, 0, VW, VH);
    // Speed lines
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 24; i++) {
      const y = (i * 37 + t * 13) % VH;
      const len = 30 + ((i * 53) % 80);
      const x = ((i * 91 + t * 17) % (VW + len)) - len;
      g.fillRect(x, y, len, 1);
    }
    const victim = w.fighters[s.transitionVictim];
    if (victim) {
      const c = ctx.chars[victim.slot]!;
      const img = this.sprites.get(c, 'hitair', { kind: 'flash' });
      if (img) {
        const prog = 1 - t / 90;
        g.drawImage(img, Math.round(40 + prog * 280 - img.width / 2 + 16), Math.round(80 + Math.sin(prog * 6) * 20 - img.height / 2 + 16));
      }
    }
    drawText(g, 'ARENA BREAK!', VW / 2, 60, { color: '#ffe066', scale: 2, align: 'center' });
    if (target) drawText(g, target.name, VW / 2, 84, { color: '#ffffff', align: 'center' });
  }

  // ------------------------------------------------------------------ HUD

  private drawHud(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, x: HudExtras): void {
    const n = w.fighters.length;
    const tag = ctx.config.rules === 'tag';
    // Two sides: 1v1, or tag teams (each side shows its point fighter + bench).
    const sides = n === 2 ? [w.fighters[0]!, w.fighters[1]!] : tag ? [0, 1].map((t) => pointOf(w, t)) : null;
    if (sides) {
      sides.forEach((f, side) => f && this.drawPlayerHud(g, ctx, w, f, side, x));
      if (tag) sides.forEach((f, side) => f && this.drawBench(g, ctx, w, f, side, x));
    } else {
      w.fighters.forEach((f, i) => this.drawCompactHud(g, ctx, w, f, i, x));
    }
    // Timer
    const t = this.theme;
    const secs = ctx.config.roundSeconds > 0 && !w.training.enabled ? Math.ceil(w.roundTimer / 60) : -1;
    g.fillStyle = t.outline;
    g.fillRect(VW / 2 - 12 - t.border, 6 - t.border, 24 + 2 * t.border, 16 + 2 * t.border);
    g.fillStyle = t.border > 1 ? '#000000' : '#2a2440';
    g.fillRect(VW / 2 - 12, 6, 24, 16);
    drawText(g, secs < 0 ? '--' : String(secs).padStart(2, '0'), VW / 2, 8, { color: secs >= 0 && secs <= 10 ? t.warn : t.text, scale: 2, align: 'center' });
    // Round pips
    for (let i = 0; i < ctx.config.roundsToWin && sides; i++) {
      for (const side of [0, 1]) {
        const won = (sides[side]?.roundWins ?? 0) > i;
        const px = side === 0 ? VW / 2 - 20 - i * 7 : VW / 2 + 15 + i * 7;
        g.fillStyle = t.outline;
        g.fillRect(px - 1, 25, 7, 5);
        g.fillStyle = won ? t.gold : '#3a3450';
        g.fillRect(px, 26, 5, 3);
      }
    }
    if (x.modeLabel) drawText(g, x.modeLabel, VW / 2, 33, { color: '#9a90c0', align: 'center' });
    if (x.holidayBanner && w.phase === PHASE.INTRO) {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(0, 44, VW, 11);
      drawText(g, x.holidayBanner.text, VW / 2, 46, { color: x.holidayBanner.color, align: 'center' });
    }
    this.drawAnnouncer(g, ctx, w, x);
    if (x.trainingLines) {
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(4, 58, 128, x.trainingLines.length * 8 + 4);
      x.trainingLines.forEach((l, i) => drawText(g, l, 7, 60 + i * 8, { color: '#bfe8ff', shadow: null }));
    }
  }

  private drawPlayerHud(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, f: FighterState, side: number, x: HudExtras): void {
    const c = ctx.chars[f.slot]!;
    const maxHp = (f.awakened !== 0 && c.awakening ? c.awakening.stats.maxHp : c.stats.maxHp) || 1;
    const barW = 160;
    const bx = side === 0 ? 8 : VW - 8 - barW;
    const by = 8;
    const ratio = Math.max(0, f.hp) / maxHp;
    const trail = (this.hpTrail[f.slot] ??= ratio);
    this.hpTrail[f.slot] = trail > ratio ? (f.hitstun > 0 || f.blockstun > 0 ? trail : Math.max(ratio, trail - 0.006)) : ratio;
    const t = this.theme;
    const b = t.border;
    g.fillStyle = t.outline;
    g.fillRect(bx - b, by - b, barW + 2 * b, 7 + 2 * b);
    g.fillStyle = t.hpBack;
    g.fillRect(bx, by, barW, 7);
    const fill = (r: number, color: string) => {
      const wpx = Math.round(barW * r);
      g.fillStyle = color;
      if (side === 0) g.fillRect(bx + barW - wpx, by, wpx, 7);
      else g.fillRect(bx, by, wpx, 7);
    };
    fill(this.hpTrail[f.slot]!, t.hpLost);
    fill(ratio, ratio > 0.3 ? t.hp : t.hpLow);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(bx, by, barW, 1);

    const nameX = side === 0 ? bx : bx + barW;
    drawText(g, x.names[f.slot] ?? c.name, nameX, by + 10, { color: t.text, align: side === 0 ? 'left' : 'right' });
    const adv = x.advantageMarks[f.slot] ?? 0;
    if (adv !== 0) {
      const label = adv > 0 ? '↑TYPE' : '↓TYPE';
      const off = textWidth(x.names[f.slot] ?? c.name) + 4;
      drawText(g, label, side === 0 ? nameX + off : nameX - off, by + 10, { color: adv > 0 ? t.good : t.bad, align: side === 0 ? 'left' : 'right' });
    }
    if (f.awakened !== 0 && c.awakening) {
      const label = c.awakening.name.toUpperCase();
      drawText(g, label, nameX, by + 20, { color: c.awakening.auraColor, align: side === 0 ? 'left' : 'right' });
      if (f.awakened > 0 && c.awakening.duration > 0) {
        const r = f.awakened / c.awakening.duration;
        g.fillStyle = c.awakening.auraColor;
        const wpx = Math.round(80 * r);
        g.fillRect(side === 0 ? bx : bx + barW - wpx, by + 29, wpx, 2);
      }
    }

    // Resources (bottom)
    let ry = VH - 12;
    c.resources.forEach((r, i) => {
      const v = f.res[i] ?? 0;
      const rw = r.kind === 'meter' ? 110 : 60;
      const rx = side === 0 ? 8 : VW - 8 - rw;
      g.fillStyle = '#000';
      g.fillRect(rx - 1, ry - 1, rw + 2, r.kind === 'meter' ? 7 : 5);
      g.fillStyle = '#1a1830';
      g.fillRect(rx, ry, rw, r.kind === 'meter' ? 5 : 3);
      const wpx = Math.round((rw * v) / Math.max(1, r.max));
      g.fillStyle = r.color;
      g.fillRect(side === 0 ? rx : rx + rw - wpx, ry, wpx, r.kind === 'meter' ? 5 : 3);
      if (r.kind === 'meter' && r.segments > 1) {
        g.fillStyle = '#000';
        for (let s = 1; s < r.segments; s++) g.fillRect(rx + Math.round((rw * s) / r.segments), ry, 1, 5);
        const bars = Math.floor(v / (r.max / r.segments));
        drawText(g, String(bars), side === 0 ? rx + rw + 4 : rx - 4, ry - 1, { color: r.color, align: side === 0 ? 'left' : 'right' });
      } else if (r.kind === 'stacks') {
        drawText(g, `${r.name} ${v}/${r.max}`, side === 0 ? rx + rw + 4 : rx - 4, ry - 2, { color: r.color, align: side === 0 ? 'left' : 'right' });
      }
      ry -= r.kind === 'meter' ? 10 : 8;
    });

    // Input history lane (training / debug): newest at the top.
    const lines = x.inputHistory[f.slot];
    if (lines && lines.length) {
      const lx = side === 0 ? 4 : VW - 60;
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.fillRect(lx, 100, 56, lines.length * 8 + 3);
      lines.forEach((l, i) => drawText(g, l, lx + 2, 102 + i * 8, { color: i === 0 ? '#ffffff' : '#a8a0c8', shadow: null }));
    }
    void w;
  }

  private drawCompactHud(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, f: FighterState, i: number, x: HudExtras): void {
    const c = ctx.chars[f.slot]!;
    const n = w.fighters.length;
    const bw = Math.min(86, Math.floor((VW - 12) / n) - 8);
    const bx = 6 + i * (bw + 8);
    const maxHp = (f.awakened !== 0 && c.awakening ? c.awakening.stats.maxHp : c.stats.maxHp) || 1;
    const ratio = Math.max(0, f.hp) / maxHp;
    const t = this.theme;
    const team = t.teams[f.team % t.teams.length]!;
    g.fillStyle = t.outline;
    g.fillRect(bx - t.border, VH - 16 - t.border, bw + 2 * t.border, 7 + 2 * t.border);
    g.fillStyle = t.hpBack;
    g.fillRect(bx, VH - 16, bw, 7);
    g.fillStyle = f.koFlag ? '#5a5070' : ratio > 0.3 ? t.hp : t.hpLow;
    g.fillRect(bx, VH - 16, Math.round(bw * ratio), 7);
    g.fillStyle = team;
    g.fillRect(bx, VH - 8, bw, 1);
    // Meter (first meter-type resource)
    const mi = c.resources.findIndex((r) => r.kind === 'meter');
    if (mi >= 0) {
      const r = c.resources[mi]!;
      g.fillStyle = r.color;
      g.fillRect(bx, VH - 6, Math.round((bw * (f.res[mi] ?? 0)) / Math.max(1, r.max)), 2);
    }
    // Team number first (a non-color cue), name cut to the bar width ("OUT" takes the right end).
    let label = `${f.team + 1} ${x.names[f.slot] ?? c.name}`;
    const room = bw - (f.koFlag ? textWidth('OUT') + 4 : 0);
    while (label.length > 2 && textWidth(label) > room) label = label.slice(0, -1);
    drawText(g, label, bx, VH - 27, { color: f.koFlag ? t.dim : team });
    if (f.koFlag) drawText(g, 'OUT', bx + bw, VH - 27, { color: t.warn, align: 'right' });
    for (let k = 0; k < ctx.config.roundsToWin; k++) {
      g.fillStyle = f.roundWins > k ? t.gold : '#3a3450';
      g.fillRect(bx + bw - 5 - k * 6, VH - 19, 4, 2);
    }
  }

  /** Tag partners waiting on the bench: a small bar each, red part = recoverable. */
  private drawBench(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, point: FighterState, side: number, x: HudExtras): void {
    const bench = w.fighters.filter((f) => f.team === point.team && f !== point);
    bench.forEach((f, k) => {
      const c = ctx.chars[f.slot]!;
      const bw = 60;
      const bx = side === 0 ? 8 : VW - 8 - bw;
      const by = 40 + k * 12;
      const max = c.stats.maxHp || 1;
      const t = this.theme;
      g.fillStyle = t.outline;
      g.fillRect(bx - t.border, by - t.border, bw + 2 * t.border, 3 + 2 * t.border);
      g.fillStyle = t.hpBack;
      g.fillRect(bx, by, bw, 3);
      g.fillStyle = t.hpRed;
      g.fillRect(side === 0 ? bx + bw - Math.round((bw * f.redHp) / max) : bx, by, Math.round((bw * Math.max(f.redHp, f.hp)) / max), 3);
      const wpx = Math.round((bw * Math.max(0, f.hp)) / max);
      g.fillStyle = f.koFlag ? '#5a5070' : t.benchHp;
      g.fillRect(side === 0 ? bx + bw - wpx : bx, by, wpx, 3);
      const label = (x.names[f.slot] ?? c.name) + (f.koFlag ? ' OUT' : '');
      drawText(g, label, side === 0 ? bx : bx + bw, by + 4, { color: f.koFlag ? t.dim : t.text, align: side === 0 ? 'left' : 'right' });
    });
    if (point.tagCooldown === 0 && bench.some((f) => !f.koFlag) && w.phase === PHASE.FIGHT) {
      drawText(g, 'TAG READY', side === 0 ? 8 : VW - 8, 34 + bench.length * 12 + 6, { color: this.theme.good, align: side === 0 ? 'left' : 'right' });
    }
  }

  private drawAnnouncer(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, x: HudExtras): void {
    // Combo counters
    for (const d of w.fighters) {
      if (d.comboHits >= 2) {
        const attacker = d.lastHitBy >= 0 ? w.fighters[d.lastHitBy] : null;
        const left = attacker ? attacker.team % 2 === 0 : d.team % 2 === 1;
        const cx = left ? 10 : VW - 10;
        drawText(g, `${d.comboHits} HITS`, cx, 70, { color: '#ffe066', scale: 2, align: left ? 'left' : 'right' });
        drawText(g, `${d.comboDamage} DMG`, cx, 86, { color: '#ffffff', align: left ? 'left' : 'right' });
      }
    }
    let msg: string | null = null;
    let color = '#ffffff';
    if (w.phase === PHASE.INTRO) {
      msg = w.phaseTimer > 30 ? `ROUND ${w.round}` : 'FIGHT!';
      color = w.phaseTimer > 30 ? '#ffffff' : '#ffe066';
    } else if (w.phase === PHASE.KO) {
      msg = w.roundTimer === 0 && ctx.config.roundSeconds > 0 ? 'TIME' : 'K.O.';
      color = '#ff4040';
    } else if (w.phase === PHASE.ROUND_END || w.phase === PHASE.MATCH_END) {
      const team = w.phase === PHASE.MATCH_END ? w.matchWinner : w.roundWinner;
      const members = w.fighters.filter((f) => f.team === team);
      const name = team >= 0 && members.length ? (members.length > 2 || ctx.config.rules === 'teams' ? `TEAM ${team + 1}` : members.map((f) => x.names[f.slot] ?? 'P?').join(' & ')) : null;
      msg = name ? `${name} WINS` : 'DRAW';
      color = '#ffe066';
    }
    if (msg) {
      g.fillStyle = this.theme.panel;
      g.fillRect(0, 92, VW, 26);
      drawText(g, msg, VW / 2, 97, { color, scale: 2, align: 'center' });
    }
  }
}

/** The on-screen fighter of a team (tag rules), or its first member. */
function pointOf(w: WorldState, team: number): FighterState | null {
  return w.fighters.find((f) => f.team === team && !f.benched) ?? w.fighters.find((f) => f.team === team) ?? null;
}

/** Pony-themed stage props (presentation only; the box is the hit area). */
function drawProp(g: CanvasRenderingContext2D, look: string, x: number, y: number, w: number, h: number, color: string, t: number): void {
  const outline = (c = '#2a1a10') => {
    g.fillStyle = c;
    g.fillRect(x - 1, y - 1, w + 2, h + 2);
  };
  switch (look) {
    case 'applecrate': {
      outline();
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      for (let yy = y + 4; yy < y + h; yy += 5) g.fillRect(x, yy, w, 1);
      g.fillRect(x + 2, y, 1, h);
      g.fillRect(x + w - 3, y, 1, h);
      // apples peeking out of the top
      for (let k = 0; k < Math.floor(w / 5); k++) {
        g.fillStyle = '#d8262c';
        g.fillRect(x + 1 + k * 5, y - 3, 4, 3);
        g.fillStyle = '#ff7070';
        g.fillRect(x + 1 + k * 5, y - 3, 1, 1);
      }
      break;
    }
    case 'haybale':
      outline('#6a4a10');
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(120,80,0,0.45)';
      for (let yy = y + 1; yy < y + h; yy += 2) for (let xx = x + ((yy >> 1) % 3); xx < x + w; xx += 3) g.fillRect(xx, yy, 1, 1);
      g.fillStyle = '#8a3a10';
      g.fillRect(x + 3, y, 1, h);
      g.fillRect(x + w - 4, y, 1, h);
      break;
    case 'rope':
      for (let yy = y; yy < y + h; yy += 2) {
        g.fillStyle = (yy >> 1) % 2 ? color : '#7a5a2a';
        g.fillRect(x + Math.round(Math.sin(t * 2 + yy / 10)), yy, w, 2);
      }
      break;
    case 'trampoline': {
      const sq = Math.round(Math.abs(Math.sin(t * 3)) * 2);
      g.fillStyle = '#5a6070';
      g.fillRect(x + 1, y + 4, 2, h - 4);
      g.fillRect(x + w - 3, y + 4, 2, h - 4);
      g.fillStyle = color;
      g.fillRect(x, y + sq, w, 4);
      g.fillStyle = '#ffffff';
      g.fillRect(x + 2, y + sq, w - 4, 1);
      break;
    }
    case 'cloud':
      g.fillStyle = '#8aa0c8';
      g.fillRect(x - 1, y + 2, w + 2, h - 1);
      g.fillStyle = color;
      g.fillRect(x, y + 3, w, h - 3);
      g.fillRect(x + 3, y, w - 6, 4);
      g.fillStyle = '#ffffff';
      g.fillRect(x + 4, y + 1, 3, 1);
      break;
    case 'cake':
      outline('#6a2040');
      g.fillStyle = '#ffd0e8';
      g.fillRect(x, y, w, h);
      g.fillStyle = color;
      g.fillRect(x, y, w, 3);
      g.fillRect(x, y + Math.floor(h / 2), w, 2);
      g.fillStyle = '#5ab4ff';
      g.fillRect(x + Math.floor(w / 2), y - 5, 1, 5);
      g.fillStyle = Math.floor(t * 8) % 2 ? '#ffe066' : '#ff9a2a';
      g.fillRect(x + Math.floor(w / 2), y - 7, 1, 2);
      break;
    case 'barrel':
    case 'teacart':
      outline();
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
      g.fillStyle = '#3a3a48';
      g.fillRect(x, y + 2, w, 1);
      g.fillRect(x, y + h - 3, w, 1);
      g.fillStyle = 'rgba(255,255,255,0.2)';
      g.fillRect(x + 2, y, 1, h);
      break;
    default:
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
  }
}
