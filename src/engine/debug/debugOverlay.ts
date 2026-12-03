/**
 * F1 debug overlay (presentation only; reads state, never writes the sim
 * directly; test actions are routed through the active scene's callbacks).
 *
 * Box colors:
 *   red     hitbox            green  hurtbox          blue   pushbox
 *   purple  armor/guard-point cyan   throw box        yellow stage zones/hazards
 *   grey    invulnerable hurtbox (outline only)       orange projectile hitbox
 *
 * Hotkeys while open (F-keys never collide with gameplay bindings):
 *   F2 reset round/positions     F4 refill HP + meters
 *   F5 dummy block mode          F6 dummy stance
 *   F7 +1000 currency (Shift: -1000)            } developer mode only
 *   F8 force next holiday date (Shift: real clock) }  (see devMode.ts)
 *   F9 addon inspector           F10 open addons folder (Shift: saves)
 *   Shift+F2 save state / Shift+F4 load state (training)
 */
import { fpToPx } from '../core/fixed';
import type { MlbHostApi } from '../../../shared/host-api';
import type { AddonRecord } from '../addons/addonLoader';
import type { HookRegistry } from '../addons/hooks';
import type { ContentRegistry } from '../data/registry';
import type { EconomyManager } from '../economy/economy';
import type { RollbackStats } from '../net/rollback';
import { isInvulnerable, projBox } from '../sim/combat';
import { CS, MOVE_BASE, type CBox, type MatchContext, type WorldState } from '../sim/types';
import { worldBox } from '../sim/world';
import { drawText } from '../render/font';
import { VH, VW } from '../render/screen';
import { developerMode } from './devMode';
import { currentMoveData, type AdvantageMeter } from './frameData';
import type { InputHistory } from './inputHistory';

export interface DebugMatchActions {
  reset(): void;
  refill(): void;
  cycleDummyBlock(): string;
  cycleDummyStance(): string;
  saveState(): string;
  loadState(): string;
}

export interface DebugMatchView {
  ctx: MatchContext;
  world: WorldState;
  /** Stage px -> virtual screen px. */
  sx(x: number): number;
  sy(y: number): number;
  history: InputHistory;
  rollback: RollbackStats | null;
  advantage: AdvantageMeter | null;
  label: string;
  /** Hex checksum of the current (or last confirmed) world state. */
  checksum(): string;
  actions: DebugMatchActions;
}

export interface DebugServices {
  host: MlbHostApi;
  economy: EconomyManager;
  registry: ContentRegistry;
  hooks: HookRegistry;
  addons(): AddonRecord[];
  fps(): number;
  /** Advance the forced date to the next holiday (returns a label). */
  cycleHoliday(back: boolean): string;
}

const CORE_NAMES: Record<number, string> = Object.fromEntries(Object.entries(CS).filter(([, v]) => typeof v === 'number').map(([k, v]) => [v as number, k]));

export class DebugOverlay {
  open = false;
  showAddons = false;
  private message = '';
  private messageTime = 0;
  private match: DebugMatchView | null = null;

  constructor(private readonly svc: DebugServices) {}

  attach(view: DebugMatchView | null): void {
    this.match = view;
  }

  private say(msg: string): void {
    this.message = msg;
    this.messageTime = 150;
  }

  /** Returns true if the key was consumed. */
  handleKey(code: string, shift: boolean): boolean {
    if (code === 'F1') {
      this.open = !this.open;
      return true;
    }
    if (!this.open) return false;
    const m = this.match?.actions;
    switch (code) {
      case 'F2':
        if (m) this.say(shift ? m.saveState() : (m.reset(), 'Round reset'));
        return true;
      case 'F4':
        if (m) this.say(shift ? m.loadState() : (m.refill(), 'HP / meters refilled'));
        return true;
      case 'F5':
        if (m) this.say(`Dummy block: ${m.cycleDummyBlock()}`);
        return true;
      case 'F6':
        if (m) this.say(`Dummy stance: ${m.cycleDummyStance()}`);
        return true;
      case 'F7':
        if (!developerMode()) return false;
        this.svc.economy.debugAdjust(shift ? -1000 : 1000);
        this.say(`${this.svc.economy.currencyName}: ${this.svc.economy.balance}`);
        return true;
      case 'F8':
        if (!developerMode()) return false;
        this.say(this.svc.cycleHoliday(shift));
        return true;
      case 'F9':
        this.showAddons = !this.showAddons;
        return true;
      case 'F10':
        void this.svc.host.openFolder(shift ? 'saves' : 'addons');
        this.say(shift ? 'Opened saves folder' : 'Opened addons folder');
        return true;
      default:
        return false;
    }
  }

  draw(g: CanvasRenderingContext2D): void {
    if (this.messageTime > 0) this.messageTime--;
    if (!this.open) return;
    if (this.match) this.drawMatch(g, this.match);
    else this.drawGlobalOnly(g);
    if (this.showAddons) this.drawAddons(g);
    if (this.messageTime > 0) {
      g.fillStyle = 'rgba(0,0,0,0.75)';
      g.fillRect(VW / 2 - 90, VH / 2 - 8, 180, 14);
      drawText(g, this.message, VW / 2, VH / 2 - 5, { color: '#ffe066', align: 'center', shadow: null });
    }
  }

  private rect(g: CanvasRenderingContext2D, v: DebugMatchView, b: CBox, color: string, fill: boolean): void {
    const x = v.sx(fpToPx(b.x));
    const y = v.sy(fpToPx(b.y));
    const w = Math.max(1, fpToPx(b.w));
    const h = Math.max(1, fpToPx(b.h));
    if (fill) {
      g.globalAlpha = 0.25;
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
      g.globalAlpha = 1;
    }
    g.fillStyle = color;
    g.fillRect(x, y, w, 1);
    g.fillRect(x, y + h - 1, w, 1);
    g.fillRect(x, y, 1, h);
    g.fillRect(x + w - 1, y, 1, h);
  }

  private drawBoxes(g: CanvasRenderingContext2D, v: DebugMatchView): void {
    const { ctx, world: w } = v;
    // Stage zones
    const layout = ctx.stage.layouts[w.stage.layout]!;
    layout.hazards.forEach((h, i) => {
      const st = w.stage.hazards[i]!;
      this.rect(g, v, { x: h.x + h.box.x, y: h.box.y, w: h.box.w, h: h.box.h }, '#ffe066', st.phase === 2);
    });
    layout.interactables.forEach((p, i) => {
      const st = w.stage.props[i]!;
      if (st.hp <= 0) return;
      this.rect(g, v, { x: p.x + p.zone.x, y: p.zone.y, w: p.zone.w, h: p.zone.h }, '#c8b040', false);
    });
    for (const f of w.fighters) {
      if (f.state === CS.TRANSITION) continue;
      const c = ctx.chars[f.slot]!;
      const anim = c.anims[f.anim]!;
      const fr = anim.frames[Math.min(f.animFrame, anim.frames.length - 1)]!;
      const inv = isInvulnerable(ctx, f);
      this.rect(g, v, worldBox(f, fr.push), '#4080ff', false);
      for (const b of fr.hurt) {
        const color = inv ? '#9a9a9a' : fr.armor || fr.guardPoint || f.armor > 0 ? '#c060ff' : '#30e060';
        this.rect(g, v, worldBox(f, b), color, !inv);
      }
      for (const b of fr.throwBoxes) this.rect(g, v, worldBox(f, b), '#30e0e0', true);
      for (const b of fr.hit) this.rect(g, v, worldBox(f, b), '#ff3040', true);
      // Pivot cross
      const px = v.sx(fpToPx(f.x));
      const py = v.sy(fpToPx(f.y));
      g.fillStyle = '#ffffff';
      g.fillRect(px - 2, py, 5, 1);
      g.fillRect(px, py - 2, 1, 5);
    }
    for (let i = 0; i < w.projectiles.length; i++) this.rect(g, v, projBox(ctx, w, i), '#ff9a30', true);
  }

  private stateName(v: DebugMatchView, slot: number): string {
    const f = v.world.fighters[slot]!;
    if (f.state >= MOVE_BASE) return v.ctx.chars[slot]!.states[f.state - MOVE_BASE]?.name ?? `move${f.state}`;
    return CORE_NAMES[f.state] ?? String(f.state);
  }

  private drawFighterPanel(g: CanvasRenderingContext2D, v: DebugMatchView, slot: number, left: boolean): void {
    const f = v.world.fighters[slot];
    if (!f) return;
    const md = currentMoveData(v.ctx, f);
    const lines = [
      `${this.stateName(v, slot)} f${f.stateFrame}`,
      `hp ${f.hp} juggle ${f.juggle}`,
      `stun h${f.hitstun} b${f.blockstun} stop${f.hitstop}`,
      `combo ${f.comboHits} scale ${f.comboScale}`,
      `pos ${fpToPx(f.x)},${fpToPx(f.y)} ${f.grounded ? 'G' : 'A'}`,
      `chg b${f.chargeBack} d${f.chargeDown}`,
    ];
    if (f.awakened !== 0) lines.push(`AWAKENED ${f.awakened < 0 ? 'inf' : f.awakened}`);
    if (md) {
      lines.push(`${md.name}: ${md.startup}/${md.active}/${md.recovery}`);
      lines.push(`dmg ${md.damage} ${md.guard}`);
      lines.push(`hit ${fmtAdv(md.onHit)} blk ${fmtAdv(md.onBlock)}`);
      lines.push(`cxl ${md.cancels}`);
    }
    const hist = v.history.lines(slot, 8);
    const w = 118;
    const x = left ? 2 : VW - w - 2;
    const y = 40;
    const h = (lines.length + hist.length) * 8 + 8;
    g.fillStyle = 'rgba(0,0,0,0.72)';
    g.fillRect(x, y, w, h);
    lines.forEach((l, i) => drawText(g, l, x + 3, y + 3 + i * 8, { color: i === 0 ? '#ffe066' : '#e8e4ff', shadow: null }));
    const hy = y + 6 + lines.length * 8;
    g.fillStyle = '#504870';
    g.fillRect(x + 3, hy - 2, w - 6, 1);
    hist.forEach((l, i) => drawText(g, l, x + 3, hy + i * 8, { color: i === 0 ? '#ffffff' : '#9a90c0', shadow: null }));
  }

  private drawMatch(g: CanvasRenderingContext2D, v: DebugMatchView): void {
    this.drawBoxes(g, v);
    this.drawFighterPanel(g, v, 0, true);
    if (v.world.fighters.length > 1) this.drawFighterPanel(g, v, 1, false);
    const adv01 = v.ctx.advantage[0]?.[1];
    const adv10 = v.ctx.advantage[1]?.[0];
    const rb = v.rollback;
    const rows = [
      `${v.label}  frame ${v.world.frame}  fps ${this.svc.fps().toFixed(0)}  sum ${v.checksum()}`,
      `type x P1>P2 ${fmtMul(adv01?.damage)} P2>P1 ${fmtMul(adv10?.damage)} ${v.ctx.config.competitive ? '(competitive)' : ''}`,
      rb
        ? `rollback ${rb.lastRollbackFrames}f max ${rb.maxRollbackFrames} total ${rb.totalRollbacks} stalls ${rb.stalls} ping ${rb.pingMs}ms${rb.desyncFrame >= 0 ? ' DESYNC@' + rb.desyncFrame : ''}`
        : 'rollback: local (no network)',
      `adv ${v.advantage?.last != null ? fmtAdv(v.advantage.last) + ' (' + v.advantage.lastKind + ')' : '-'}  ${this.svc.economy.currencyName} ${this.svc.economy.balance}  date ${this.svc.economy.clock.todayKey()}${this.svc.economy.clock.overridden ? '*' : ''}`,
      developerMode() ? 'F2 reset F4 refill F5 blk F6 stance F7 $ F8 date F9 addons F10 dir' : 'F2 reset F4 refill F5 block F6 stance F9 addons F10 folders',
    ];
    const h = rows.length * 8 + 4;
    g.fillStyle = 'rgba(0,0,0,0.72)';
    g.fillRect(0, VH - h - 22, VW, h);
    rows.forEach((r, i) => drawText(g, r, 3, VH - h - 20 + i * 8, { color: i === rows.length - 1 ? '#9af0ff' : '#ffffff', shadow: null }));
  }

  private drawGlobalOnly(g: CanvasRenderingContext2D): void {
    const e = this.svc.economy;
    const rows = [
      `DEBUG  fps ${this.svc.fps().toFixed(0)}  ${e.currencyName} ${e.balance}  date ${e.clock.todayKey()}${e.clock.overridden ? ' (forced)' : ''}`,
      `events: ${e.activeEvents().map((x) => x.holiday.name).join(', ') || 'none'}  sandbox ${e.sandboxUnlockAll ? 'ON' : 'off'}`,
      `chars ${this.svc.registry.characters.size} stages ${this.svc.registry.stages.size} hooks ${this.svc.hooks.count()} issues ${this.svc.registry.issues.length}`,
      developerMode() ? 'F7 $  F8 date  F9 addons  F10 folders' : 'F9 addons  F10 folders',
    ];
    g.fillStyle = 'rgba(0,0,0,0.72)';
    g.fillRect(0, VH - rows.length * 8 - 6, VW, rows.length * 8 + 6);
    rows.forEach((r, i) => drawText(g, r, 3, VH - rows.length * 8 - 3 + i * 8, { color: '#ffffff', shadow: null }));
  }

  private drawAddons(g: CanvasRenderingContext2D): void {
    const recs = this.svc.addons();
    const x = 60;
    const y = 30;
    const w = VW - 120;
    const lines: Array<[string, string]> = [['ADDON INSPECTOR (F9 to close)', '#ffe066']];
    if (!recs.length) lines.push(['No addons found in the addons folder.', '#c0c0c0']);
    for (const r of recs) {
      const col = r.status === 'loaded' ? '#7ee06a' : r.status === 'partial' ? '#ffd040' : r.status === 'disabled' ? '#9a9a9a' : '#ff6060';
      lines.push([`${r.name} v${r.version} [${r.status}]`, col]);
      const c = r.contributed;
      lines.push([` +${c.characters.length}ch ${c.stages.length}st ${c.palettes.length}pal ${c.achievements}ach ${c.holidays}hol ${c.hooks}hooks`, '#c8c4e0']);
      for (const e of r.errors.slice(0, 3)) lines.push([` ! ${e}`.slice(0, 60), '#ff8080']);
      for (const e of r.warnings.slice(0, 2)) lines.push([` ~ ${e}`.slice(0, 60), '#ffd080']);
    }
    for (const e of this.svc.hooks.errors.slice(-3)) lines.push([`hook ${e.owner}/${e.hook}: ${e.message}`.slice(0, 60), '#ff8080']);
    for (const i of this.svc.registry.issues.slice(-4)) lines.push([`${i.severity} ${i.source}: ${i.message}`.slice(0, 60), i.severity === 'error' ? '#ff8080' : '#ffd080']);
    g.fillStyle = 'rgba(10,6,24,0.92)';
    g.fillRect(x, y, w, lines.length * 9 + 6);
    g.fillStyle = '#6a5acd';
    g.fillRect(x, y, w, 1);
    lines.forEach(([t, c], i) => drawText(g, t, x + 4, y + 4 + i * 9, { color: c, shadow: null }));
  }
}

function fmtAdv(n: number | null): string {
  if (n === null) return 'KD';
  return n > 0 ? `+${n}` : String(n);
}

function fmtMul(permille: number | undefined): string {
  return permille === undefined ? '-' : `${(permille / 1000).toFixed(2)}x`;
}
