/**
 * In-Game Clock & holiday calendar. Reads the real date (outside the
 * deterministic simulation) and supports a debug/test date override so any
 * holiday can be tested on demand.
 */
import type { HolidayJson } from '../data/schema';

export interface HolidayWindow {
  holiday: HolidayJson;
  start: Date;
  /** Inclusive end day (window ends at 23:59:59 of this day). */
  end: Date;
  /** Year the event instance started: gifts are claimable once per instance. */
  eventYear: number;
}

function md(s: string): [number, number] {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) throw new Error(`Bad MM-DD date "${s}"`);
  return [Number(m[1]), Number(m[2])];
}

function day(year: number, month: number, d: number): Date {
  return new Date(year, month - 1, d, 0, 0, 0, 0);
}

function endOfDay(dt: Date): Date {
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 23, 59, 59, 999);
}

/** nth weekday (0=Sun..6=Sat) of a month; nth=-1 means last. */
export function nthWeekday(year: number, month: number, weekday: number, nth: number): Date {
  if (nth < 0) {
    const last = new Date(year, month, 0);
    const diff = (last.getDay() - weekday + 7) % 7;
    return day(year, month, last.getDate() - diff);
  }
  const first = day(year, month, 1);
  const offset = (weekday - first.getDay() + 7) % 7;
  return day(year, month, 1 + offset + (nth - 1) * 7);
}

/** All windows of a holiday that could contain dates in `year`. */
export function holidayWindows(h: HolidayJson, year: number): HolidayWindow[] {
  const out: HolidayWindow[] = [];
  if (h.dates) {
    for (const [y, [s, e]] of Object.entries(h.dates)) {
      const yy = Number(y);
      const [sm, sd] = md(s);
      const [em, ed] = md(e);
      const start = day(yy, sm, sd);
      let end = day(yy, em, ed);
      if (end < start) end = day(yy + 1, em, ed);
      out.push({ holiday: h, start, end: endOfDay(end), eventYear: yy });
    }
    return out;
  }
  if (h.rule) {
    for (const yy of [year - 1, year]) {
      const start = nthWeekday(yy, h.rule.month, h.rule.weekday, h.rule.nth);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + Math.max(0, h.rule.days - 1));
      out.push({ holiday: h, start, end: endOfDay(end), eventYear: yy });
    }
    return out;
  }
  if (h.start && h.end) {
    const [sm, sd] = md(h.start);
    const [em, ed] = md(h.end);
    const wraps = em < sm || (em === sm && ed < sd);
    for (const yy of [year - 1, year]) {
      const start = day(yy, sm, sd);
      const end = wraps ? day(yy + 1, em, ed) : day(yy, em, ed);
      out.push({ holiday: h, start, end: endOfDay(end), eventYear: yy });
    }
  }
  return out;
}

export class CalendarClock {
  private override: Date | null = null;
  private holidays: HolidayJson[] = [];

  setHolidays(list: HolidayJson[]): void {
    this.holidays = list;
  }

  /** Debug/test override (e.g. "2026-12-24"); null restores the real clock. */
  setOverride(date: string | Date | null): void {
    if (date === null) this.override = null;
    else if (date instanceof Date) this.override = date;
    else {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
      if (!m) throw new Error(`Override must be YYYY-MM-DD, got "${date}"`);
      this.override = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
    }
  }

  get overridden(): boolean {
    return this.override !== null;
  }

  now(): Date {
    return this.override ? new Date(this.override) : new Date();
  }

  /** Local calendar day key, e.g. "2026-12-02". */
  todayKey(): string {
    const d = this.now();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  activeEvents(at: Date = this.now()): HolidayWindow[] {
    const out: HolidayWindow[] = [];
    for (const h of this.holidays) {
      for (const w of holidayWindows(h, at.getFullYear())) {
        if (at >= w.start && at <= w.end) {
          out.push(w);
          break;
        }
      }
    }
    return out;
  }

  /** Product of all active currency multipliers, as permille. */
  currencyMultiplierPermille(at: Date = this.now()): number {
    let m = 1000;
    for (const w of this.activeEvents(at)) {
      const mult = w.holiday.modifiers?.currencyMultiplier;
      if (mult && mult > 0) m = Math.round((m * Math.round(mult * 1000)) / 1000);
    }
    return m;
  }

  /** Next upcoming event start (for "coming soon" UI). */
  nextEvent(at: Date = this.now()): HolidayWindow | null {
    let best: HolidayWindow | null = null;
    for (const h of this.holidays) {
      for (const yy of [at.getFullYear(), at.getFullYear() + 1]) {
        for (const w of holidayWindows(h, yy)) {
          if (w.start > at && (!best || w.start < best.start)) best = w;
        }
      }
    }
    return best;
  }

  /** Dates convenient for the debug "force holiday" cycle (one per holiday). */
  debugDates(year: number = this.now().getFullYear()): Array<{ label: string; date: string }> {
    const out: Array<{ label: string; date: string }> = [];
    for (const h of this.holidays) {
      const ws = holidayWindows(h, year);
      const w = ws.find((x) => x.start.getFullYear() === year) ?? ws[0];
      if (!w) continue;
      const d = w.start;
      out.push({ label: h.name, date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` });
    }
    return out;
  }
}
