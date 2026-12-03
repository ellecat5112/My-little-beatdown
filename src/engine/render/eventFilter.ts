/**
 * Rollback-safe presentation event filter.
 *
 * The simulation tags every sound/VFX event with (frame, kind, id, entity).
 * When rollback re-simulates frames, the same events are emitted again; this
 * filter remembers what was already played and drops duplicates, so sounds
 * never echo and sparks never double. Events newly produced by a correction
 * are played only if still fresh (within STALE_FRAMES of the present).
 */
import type { SimEvent } from '../sim/types';

const STALE_FRAMES = 6;
const KEEP_FRAMES = 180;

export class EventFilter {
  private seen = new Map<string, number>();
  private newest = 0;

  key(e: SimEvent): string {
    return `${e.frame}|${e.kind}|${e.id}|${e.entity}|${e.param}`;
  }

  /** Returns only the events that should be presented now. */
  accept(events: readonly SimEvent[], resim: boolean): SimEvent[] {
    const out: SimEvent[] = [];
    for (const e of events) {
      if (e.frame > this.newest) this.newest = e.frame;
      const k = this.key(e);
      if (this.seen.has(k)) continue;
      this.seen.set(k, e.frame);
      if (resim && this.newest - e.frame > STALE_FRAMES) continue;
      out.push(e);
    }
    if (this.seen.size > 2000) {
      for (const [k, f] of this.seen) if (f < this.newest - KEEP_FRAMES) this.seen.delete(k);
    }
    return out;
  }

  reset(): void {
    this.seen.clear();
    this.newest = 0;
  }
}
