/**
 * Match renderer: camera, parallax stage, hazards/props, fighters (palettes,
 * Awakening palettes, hit-flash silhouettes, afterimage trails, auras),
 * projectiles, particles and the HUD. Reads the world state; never writes it.
 */
import { fpToPx } from '../core/fixed';
import { CS, PHASE, MOVE_BASE, type CompiledCharacter, type FighterState, type MatchContext, type WorldState } from '../sim/types';
import { drawText, textWidth } from './font';
import { VH, VW } from './screen';
import { FX_PIVOTS, SpriteBank } from './sprites';
import { StageRenderer } from './stageRenderer';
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

export class MatchRenderer {
  readonly stage = new StageRenderer();
  readonly cam: Camera = { left: -VW / 2, yOff: 0, groundY: 196 };
  private ghosts: Ghost[][] = [];
  private hpTrail: number[] = [];
  private lastLayout = -1;
  private timeSec = 0;
  animatedParallax = true;

  constructor(private readonly vfx: VfxManager, readonly sprites: SpriteBank = new SpriteBank()) {}

  reset(): void {
    this.ghosts = [];
    this.hpTrail = [];
    this.lastLayout = -1;
    this.cam.left = -VW / 2;
  }

  private updateCamera(ctx: MatchContext, w: WorldState): void {
    const layout = ctx.stage.layouts[w.stage.layout]!;
    this.cam.groundY = layout.groundY;
    const live = w.fighters.filter((f) => !f.koFlag || w.phase !== PHASE.FIGHT);
    const xs = (live.length ? live : w.fighters).map((f) => fpToPx(f.x));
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
    const top = Math.min(...w.fighters.map((f) => fpToPx(f.y)));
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
    const shakeX = this.vfx.shakeX;
    const shakeY = this.vfx.shakeY;
    g.save();
    g.translate(shakeX, shakeY);
    // Stage renderer expects the camera's left edge measured from the left wall.
    const stageLeftEdgeX = Math.round(this.cam.left + ctx.stage.layouts[w.stage.layout]!.width / 2);
    this.stage.draw(g, ctx.stage, w.stage.layout, stageLeftEdgeX, this.cam.yOff, this.timeSec, this.animatedParallax, false);

    // Super-freeze / Awakening darken
    if (this.vfx.superDarken > 0 || w.superFreeze > 0) {
      g.fillStyle = 'rgba(8,4,20,0.55)';
      g.fillRect(-8, -8, VW + 16, VH + 16);
    }

    this.drawStageObjects(g, ctx, w);
    // Fighters: draw the one currently attacking last so it sits on top.
    const order = [...w.fighters].sort((a, b) => (a.state >= MOVE_BASE ? 1 : 0) - (b.state >= MOVE_BASE ? 1 : 0));
    for (const f of order) this.drawFighter(g, ctx, w, f, extras.paletteIds[f.slot] ?? 'default');
    this.drawProjectiles(g, ctx, w, extras.paletteIds);
    this.vfx.draw(g, this.cam.left, this.cam.yOff - this.cam.groundY);
    this.stage.draw(g, ctx.stage, w.stage.layout, stageLeftEdgeX, this.cam.yOff, this.timeSec, this.animatedParallax, true);
    g.restore();

    if (w.stage.transitionTimer > 0) this.drawTransition(g, ctx, w);
    if (this.vfx.screenFlash > 0) {
      g.globalAlpha = Math.min(0.85, this.vfx.screenFlash / 12);
      g.fillStyle = this.vfx.screenFlashColor;
      g.fillRect(0, 0, VW, VH);
      g.globalAlpha = 1;
    }
    this.drawHud(g, ctx, w, extras);
  }

  private drawStageObjects(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState): void {
    const layout = ctx.stage.layouts[w.stage.layout]!;
    layout.hazards.forEach((h, i) => {
      const st = w.stage.hazards[i]!;
      const x = this.sx(fpToPx(h.x));
      const gy = this.sy(0);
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
      // Interact prompt
      if (st.thrownBy < 0) {
        const zl = fpToPx(p.x + p.zone.x);
        const zr = zl + fpToPx(p.zone.w);
        if (w.fighters.some((f) => fpToPx(f.x) >= zl && fpToPx(f.x) <= zr && f.grounded)) {
          drawText(g, p.meterCost > 0 ? `I ${p.meterCost / 1000}B` : 'I', x, by - 10, { color: '#ffe066', align: 'center' });
        }
      }
    });
  }

  private drawFighter(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, f: FighterState, paletteId: string): void {
    const c = ctx.chars[f.slot]!;
    const anim = c.anims[f.anim]!;
    const fr = anim.frames[Math.min(f.animFrame, anim.frames.length - 1)]!;
    if (f.state === CS.TRANSITION) return;
    const px = fpToPx(f.x);
    const py = fpToPx(f.y);
    const awakened = f.awakened !== 0 && !!c.awakening;
    const pal = awakened ? c.awakening!.palette : paletteId;
    const ghosts = (this.ghosts[f.slot] ??= []);
    const sd = f.state >= MOVE_BASE ? c.states[f.state - MOVE_BASE] : null;
    const trailing = this.vfx.settings.afterimages && (sd?.afterimage || f.state === CS.DASH || f.state === CS.AIRDASH || f.state === CS.BACKDASH || (awakened && f.state >= MOVE_BASE));
    if (trailing && w.frame % 2 === 0) {
      ghosts.push({ x: px, y: py, sprite: fr.sprite, facing: f.facing, pivotX: fr.pivotX, pivotY: fr.pivotY, life: 10 });
      if (ghosts.length > 5) ghosts.shift();
    }
    const tint = awakened ? c.awakening!.auraColor : '#7ab8ff';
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
    this.blit(g, img, px, py, f.facing, fr.pivotX, fr.pivotY, fr.offX + shakeX, fr.offY);
    g.globalAlpha = 1;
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
      const pivot = FX_PIVOTS[fr.sprite] ?? [16, 16];
      const x = fpToPx(p.x);
      const y = fpToPx(p.y);
      if (img) this.blit(g, img, x, y, p.facing, pivot[0], pivot[1], 0, 0);
      if (def.trail) {
        const pp = c.palettes.find((q) => q.id === pal) ?? c.palettes[0]!;
        this.vfx.trail(x - p.facing * 6, y, pp.colors[7] ?? '#fff');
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
        g.drawImage(img, Math.round(40 + prog * 280), Math.round(80 + Math.sin(prog * 6) * 20));
      }
    }
    drawText(g, 'ARENA BREAK!', VW / 2, 60, { color: '#ffe066', scale: 2, align: 'center' });
    if (target) drawText(g, target.name, VW / 2, 84, { color: '#ffffff', align: 'center' });
  }

  // ------------------------------------------------------------------ HUD

  private drawHud(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, x: HudExtras): void {
    const n = w.fighters.length;
    if (n === 2) {
      this.drawPlayerHud(g, ctx, w, w.fighters[0]!, 0, x);
      this.drawPlayerHud(g, ctx, w, w.fighters[1]!, 1, x);
    } else {
      w.fighters.forEach((f, i) => this.drawCompactHud(g, ctx, f, i, x));
    }
    // Timer
    const secs = ctx.config.roundSeconds > 0 && !w.training.enabled ? Math.ceil(w.roundTimer / 60) : -1;
    g.fillStyle = '#000000';
    g.fillRect(VW / 2 - 13, 5, 26, 18);
    g.fillStyle = '#2a2440';
    g.fillRect(VW / 2 - 12, 6, 24, 16);
    drawText(g, secs < 0 ? '--' : String(secs).padStart(2, '0'), VW / 2, 8, { color: secs >= 0 && secs <= 10 ? '#ff5050' : '#ffffff', scale: 2, align: 'center' });
    // Round pips
    for (let i = 0; i < ctx.config.roundsToWin && n === 2; i++) {
      for (const side of [0, 1]) {
        const won = w.fighters[side]!.roundWins > i;
        const px = side === 0 ? VW / 2 - 20 - i * 7 : VW / 2 + 15 + i * 7;
        g.fillStyle = '#000';
        g.fillRect(px - 1, 25, 7, 5);
        g.fillStyle = won ? '#ffe066' : '#3a3450';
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
    g.fillStyle = '#000000';
    g.fillRect(bx - 1, by - 1, barW + 2, 9);
    g.fillStyle = '#3a1020';
    g.fillRect(bx, by, barW, 7);
    const fill = (r: number, color: string) => {
      const wpx = Math.round(barW * r);
      g.fillStyle = color;
      if (side === 0) g.fillRect(bx + barW - wpx, by, wpx, 7);
      else g.fillRect(bx, by, wpx, 7);
    };
    fill(this.hpTrail[f.slot]!, '#ff3040');
    fill(ratio, ratio > 0.3 ? '#ffd040' : '#ff8a20');
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(bx, by, barW, 1);

    const nameX = side === 0 ? bx : bx + barW;
    drawText(g, x.names[f.slot] ?? c.name, nameX, by + 10, { color: '#ffffff', align: side === 0 ? 'left' : 'right' });
    const adv = x.advantageMarks[f.slot] ?? 0;
    if (adv !== 0) {
      const label = adv > 0 ? '↑TYPE' : '↓TYPE';
      const off = textWidth(x.names[f.slot] ?? c.name) + 4;
      drawText(g, label, side === 0 ? nameX + off : nameX - off, by + 10, { color: adv > 0 ? '#7ee06a' : '#ff7a7a', align: side === 0 ? 'left' : 'right' });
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

  private drawCompactHud(g: CanvasRenderingContext2D, ctx: MatchContext, f: FighterState, i: number, x: HudExtras): void {
    const c = ctx.chars[f.slot]!;
    const bw = 86;
    const bx = 6 + i * (bw + 8);
    const ratio = Math.max(0, f.hp) / c.stats.maxHp;
    g.fillStyle = '#000';
    g.fillRect(bx - 1, VH - 16, bw + 2, 7);
    g.fillStyle = '#ffd040';
    g.fillRect(bx, VH - 15, Math.round(bw * ratio), 5);
    drawText(g, x.names[f.slot] ?? c.name, bx, VH - 26, { color: '#fff' });
  }

  private drawAnnouncer(g: CanvasRenderingContext2D, ctx: MatchContext, w: WorldState, x: HudExtras): void {
    // Combo counters
    for (const d of w.fighters) {
      if (d.comboHits >= 2) {
        const attackerSide = d.lastHitBy >= 0 ? d.lastHitBy : d.slot === 0 ? 1 : 0;
        const left = attackerSide === 0;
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
      const name = team >= 0 ? x.names[w.fighters.find((f) => f.team === team)?.slot ?? 0] ?? 'P?' : null;
      msg = name ? `${name} WINS` : 'DRAW';
      color = '#ffe066';
    }
    if (msg) {
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(0, 92, VW, 26);
      drawText(g, msg, VW / 2, 97, { color, scale: 2, align: 'center' });
    }
  }
}
