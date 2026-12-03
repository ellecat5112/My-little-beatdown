/**
 * Static frame data derived from compiled move data, plus a live
 * frame-advantage meter for Training mode.
 */
import { CS, MOVE_BASE, type CompiledCharacter, type CState, type FighterState, type MatchContext, type WorldState } from '../sim/types';
import { isActionable, isBlockState, isHitState } from '../sim/world';

export interface MoveFrameData {
  name: string;
  startup: number;
  active: number;
  recovery: number;
  total: number;
  damage: number;
  /** Advantage if the first active frame connects (hitstun - remaining frames). */
  onHit: number | null;
  onBlock: number | null;
  guard: string;
  cancels: string;
}

const GUARD_NAMES = ['high', 'low', 'mid', 'overhead', 'unblockable'];

export function frameDataOf(c: CompiledCharacter, st: CState): MoveFrameData {
  const anim = c.anims[st.anim]!;
  const total = anim.length;
  const hasActive = st.activeStart >= 0;
  const startup = hasActive ? st.activeStart + 1 : 0;
  const active = hasActive ? st.activeEnd - st.activeStart + 1 : 0;
  const recovery = hasActive ? Math.max(0, total - st.activeEnd - 1) : total;
  const h = st.hits[0];
  const remaining = active - 1 + recovery;
  const cancelBits: string[] = [];
  if (st.cancels & 1) cancelBits.push('N');
  if (st.cancels & 2) cancelBits.push('C');
  if (st.cancels & 4) cancelBits.push('Sp');
  if (st.cancels & 8) cancelBits.push('Su');
  if (st.cancels & 16) cancelBits.push('Aw');
  if (st.jumpCancel) cancelBits.push('J');
  return {
    name: st.name,
    startup,
    active,
    recovery,
    total,
    damage: st.hits.reduce((s, x) => s + x.damage, 0) + (st.throwDef?.damage ?? 0),
    onHit: h && !h.launch && h.knockdown === 0 ? h.hitstun - remaining : null,
    onBlock: h ? h.blockstun - remaining : null,
    guard: h ? GUARD_NAMES[h.guard] ?? '?' : st.throwDef ? 'throw' : '-',
    cancels: cancelBits.join(' ') || '-',
  };
}

export function currentMoveData(ctx: MatchContext, f: FighterState): MoveFrameData | null {
  if (f.state < MOVE_BASE) return null;
  const c = ctx.chars[f.slot]!;
  const st = c.states[f.state - MOVE_BASE];
  return st ? frameDataOf(c, st) : null;
}

/**
 * Measures real frame advantage after an exchange: once both fighters have
 * been busy (hit/block/attack) it records the frame each becomes actionable.
 */
export class AdvantageMeter {
  private busySince = -1;
  private freeAt: number[] = [-1, -1];
  last: number | null = null;
  lastKind: 'hit' | 'block' | null = null;

  update(w: WorldState): void {
    const [a, b] = w.fighters;
    if (!a || !b) return;
    // Only exchanges where one fighter attacked and the other was hit / blocked.
    const struck = (d: FighterState, atk: FighterState) => (isHitState(d.state) || isBlockState(d.state)) && atk.state >= MOVE_BASE;
    const interacting = struck(a, b) || struck(b, a);
    if (interacting && this.busySince < 0) {
      this.busySince = w.frame;
      this.freeAt = [-1, -1];
      this.lastKind = isBlockState(a.state) || isBlockState(b.state) ? 'block' : 'hit';
    }
    if (this.busySince < 0) return;
    [a, b].forEach((f, i) => {
      if (this.freeAt[i]! < 0 && isActionable(f) && f.state !== CS.JUMP) this.freeAt[i] = w.frame;
    });
    if (this.freeAt[0]! >= 0 && this.freeAt[1]! >= 0) {
      // Positive = P1 recovers first. Knockdowns / resets are not "advantage".
      const adv = this.freeAt[1]! - this.freeAt[0]!;
      if (Math.abs(adv) <= 60) this.last = adv;
      this.busySince = -1;
    } else if (w.frame - this.busySince > 240) {
      this.busySince = -1;
    }
  }

  reset(): void {
    this.busySince = -1;
    this.last = null;
  }
}
