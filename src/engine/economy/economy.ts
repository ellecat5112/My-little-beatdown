/**
 * Economy & Calendar Manager: currency earning/spending, locked-by-default
 * roster unlocks, palettes, wagers, holiday gifts and achievements — all
 * persisted in the user's save profile.
 */
import type { AchievementJson, HolidayGiftJson, RewardJson } from '../data/schema';
import type { ContentRegistry } from '../data/registry';
import type { HookRegistry } from '../addons/hooks';
import { CalendarClock, type HolidayWindow } from './calendar';
import type { ProfileStore } from './profile';

export interface Toast {
  kind: 'currency' | 'unlock' | 'achievement' | 'gift' | 'info' | 'error';
  title: string;
  detail?: string;
}

export interface MatchSummary {
  mode: 'versus' | 'training' | 'arcade' | 'story' | 'online';
  won: boolean;
  vsCpu: boolean;
  playerCharacter: string | null;
  perfectRounds: number;
  maxCombo: number;
  finishedWithAwakening: boolean;
  awakenings: number;
  transitions: number;
}

export interface RewardLine {
  label: string;
  amount: number;
}

export type UnlockResult = { ok: true } | { ok: false; reason: 'unknown' | 'already' | 'funds' | 'gift' };

export class EconomyManager {
  readonly clock = new CalendarClock();
  private toastListeners: Array<(t: Toast) => void> = [];
  /** Training/local debug override: everything usable without buying. */
  sandboxUnlockAll = false;

  constructor(
    private readonly store: ProfileStore,
    private readonly registry: ContentRegistry,
    private readonly hooks: HookRegistry,
  ) {
    this.clock.setHolidays([...registry.holidays.values()]);
  }

  get profile() {
    return this.store.profile;
  }

  get balance(): number {
    return this.store.profile.currency;
  }

  get currencyName(): string {
    return this.registry.economy.currencyName;
  }

  onToast(fn: (t: Toast) => void): void {
    this.toastListeners.push(fn);
  }

  toast(t: Toast): void {
    for (const l of this.toastListeners) l(t);
  }

  private log(amount: number, reason: string): void {
    const p = this.store.profile;
    p.transactions.push({ t: this.clock.now().toISOString(), amount, reason, balance: p.currency });
    if (p.transactions.length > 100) p.transactions.splice(0, p.transactions.length - 100);
  }

  /** Earn currency (applies active holiday multipliers and addon reward hooks). */
  earn(amount: number, reason: string, opts: { holidayBonus?: boolean; playerCharacter?: string | null } = {}): number {
    let value = Math.max(0, Math.floor(amount));
    if (opts.holidayBonus !== false) value = Math.floor((value * this.clock.currencyMultiplierPermille()) / 1000);
    value = Math.max(0, Math.floor(this.hooks.transform('economy.modifyReward', { amount: value, reason, playerCharacter: opts.playerCharacter ?? null }, 'amount')));
    if (value === 0) return 0;
    this.store.profile.currency += value;
    this.log(value, reason);
    this.store.save();
    return value;
  }

  spend(amount: number, reason: string): boolean {
    const p = this.store.profile;
    if (amount < 0 || p.currency < amount) return false;
    p.currency -= amount;
    this.log(-amount, reason);
    this.store.save();
    return true;
  }

  /** Debug tool: adjust balance directly (no multipliers). */
  /** Most bits the dev tools will hand out (keeps the profile number sane). */
  static readonly DEBUG_MAX = 999_999_999;

  /** Debug tool: set the balance to an exact amount (dev tools). */
  debugSet(amount: number): void {
    const p = this.store.profile;
    const v = Math.max(0, Math.min(EconomyManager.DEBUG_MAX, Math.floor(amount)));
    const delta = v - p.currency;
    if (delta === 0) return;
    p.currency = v;
    this.log(delta, 'dev tools');
    this.store.save();
  }

  debugAdjust(delta: number): void {
    const p = this.store.profile;
    p.currency = Math.max(0, Math.min(EconomyManager.DEBUG_MAX, p.currency + delta));
    this.log(delta, 'debug adjust');
    this.store.save();
  }

  // ------------------------------------------------------------ roster

  isCharacterUnlocked(id: string): boolean {
    const c = this.registry.characters.get(id);
    if (!c) return false;
    return this.sandboxUnlockAll || !c.lockedByDefault || this.store.profile.unlockedCharacters.includes(id);
  }

  /** Name of the holiday that gives this character away, if any. */
  giftHolidayFor(id: string): string | null {
    for (const h of this.registry.holidays.values()) {
      if (h.gifts.some((g) => g.type === 'character' && g.id === id)) return h.name;
    }
    return null;
  }

  unlockCharacter(id: string, free = false): UnlockResult {
    const c = this.registry.characters.get(id);
    if (!c) return { ok: false, reason: 'unknown' };
    if (!c.lockedByDefault || this.store.profile.unlockedCharacters.includes(id)) return { ok: false, reason: 'already' };
    if (!free && c.giftOnly) return { ok: false, reason: 'gift' };
    if (!free && !this.spend(c.unlockCost, `unlock character ${id}`)) return { ok: false, reason: 'funds' };
    this.store.profile.unlockedCharacters.push(id);
    this.bumpStat('unlocks', 1);
    this.store.save();
    this.toast({ kind: 'unlock', title: `${c.name} unlocked!`, detail: free ? 'Gift' : `-${c.unlockCost} ${this.currencyName}` });
    return { ok: true };
  }

  isPaletteUnlocked(charId: string, paletteId: string): boolean {
    const c = this.registry.characters.get(charId);
    const p = c?.palettes.find((x) => x.id === paletteId);
    if (!p) return false;
    return this.sandboxUnlockAll || !p.lockedByDefault || this.store.profile.unlockedPalettes.includes(`${charId}:${paletteId}`);
  }

  unlockPalette(charId: string, paletteId: string, free = false): UnlockResult {
    const c = this.registry.characters.get(charId);
    const p = c?.palettes.find((x) => x.id === paletteId);
    if (!c || !p) return { ok: false, reason: 'unknown' };
    const key = `${charId}:${paletteId}`;
    if (!p.lockedByDefault || this.store.profile.unlockedPalettes.includes(key)) return { ok: false, reason: 'already' };
    if (!free && !this.spend(p.unlockCost ?? 0, `unlock palette ${key}`)) return { ok: false, reason: 'funds' };
    this.store.profile.unlockedPalettes.push(key);
    this.store.save();
    this.toast({ kind: 'unlock', title: `${p.name} palette unlocked`, detail: c.name });
    return { ok: true };
  }

  /** Grant any reward (achievements, gifts, ladders, chapters). */
  grant(r: RewardJson, reason: string): string {
    switch (r.type) {
      case 'currency': {
        const v = this.earn(r.amount ?? 0, reason, { holidayBonus: false });
        return `+${v} ${this.currencyName}`;
      }
      case 'character':
        if (r.id) this.unlockCharacter(r.id, true);
        return `Character: ${this.registry.characters.get(r.id ?? '')?.name ?? r.id}`;
      case 'palette':
        if (r.character && r.id) this.unlockPalette(r.character, r.id, true);
        return `Palette: ${r.id}`;
      default:
        if (r.id && !this.store.profile.unlockedItems.includes(`${r.type}:${r.id}`)) {
          this.store.profile.unlockedItems.push(`${r.type}:${r.id}`);
          this.store.save();
        }
        return `${r.type}: ${r.id}`;
    }
  }

  // ------------------------------------------------------- match payouts

  /** Compute and award end-of-match currency. Training never pays out. */
  awardMatch(s: MatchSummary): { lines: RewardLine[]; total: number } {
    const lines: RewardLine[] = [];
    if (s.mode === 'training') return { lines, total: 0 };
    const r = this.registry.economy.rewards;
    lines.push({ label: 'Match complete', amount: r.matchComplete });
    if (s.won) lines.push({ label: 'Victory', amount: r.matchWin });
    if (s.perfectRounds > 0) lines.push({ label: `Perfect x${s.perfectRounds}`, amount: r.perfectRound * s.perfectRounds });
    if (s.maxCombo > 10) lines.push({ label: `Style: ${s.maxCombo}-hit combo`, amount: r.comboBonusPerHitOver10 * (s.maxCombo - 10) });
    if (s.won && s.finishedWithAwakening) lines.push({ label: 'Awakening finish', amount: r.awakeningFinish });
    const today = this.clock.todayKey();
    if (s.won && this.store.profile.lastWinDay !== today) {
      lines.push({ label: 'First win of the day', amount: r.firstWinOfDay });
      this.store.profile.lastWinDay = today;
    }
    const base = lines.reduce((a, l) => a + l.amount, 0);
    const total = this.earn(base, `${s.mode} match`, { playerCharacter: s.playerCharacter });
    if (total !== base) lines.push({ label: 'Event / add-on bonus', amount: total - base });

    this.bumpStat('matchesPlayed', 1);
    if (s.won) this.bumpStat('wins', 1);
    if (s.perfectRounds) this.bumpStat('perfectRounds', s.perfectRounds);
    if (s.awakenings) this.bumpStat('awakenings', s.awakenings);
    if (s.transitions) this.bumpStat('transitions', s.transitions);
    this.maxStat('bestCombo', s.maxCombo);
    this.store.save();
    return { lines, total };
  }

  /** Challenge bout / wager: stake is taken up front, payout on a win. */
  placeWager(stake: number): boolean {
    const w = this.registry.economy.wager;
    if (stake < w.minStake || stake > w.maxStake) return false;
    return this.spend(stake, 'wager stake');
  }

  settleWager(stake: number, won: boolean): number {
    if (!won) return 0;
    const payout = Math.floor(stake * this.registry.economy.wager.payoutMultiplier);
    return this.earn(payout, 'wager payout', { holidayBonus: false });
  }

  // --------------------------------------------------------- achievements

  bumpStat(stat: string, delta: number): void {
    const s = this.store.profile.stats;
    s[stat] = (s[stat] ?? 0) + delta;
    this.checkAchievements(stat);
  }

  maxStat(stat: string, value: number): void {
    const s = this.store.profile.stats;
    if ((s[stat] ?? 0) < value) {
      s[stat] = value;
      this.checkAchievements(stat);
    }
  }

  private checkAchievements(stat: string): void {
    const p = this.store.profile;
    for (const a of this.registry.achievements.values()) {
      if (a.stat !== stat || p.achievements[a.id]) continue;
      if ((p.stats[stat] ?? 0) >= a.goal) {
        p.achievements[a.id] = { unlockedAt: this.clock.now().toISOString() };
        const rewardText = a.reward ? this.grant(a.reward, `achievement ${a.id}`) : '';
        this.toast({ kind: 'achievement', title: `Achievement: ${a.name}`, detail: rewardText || a.description });
        this.store.save();
      }
    }
  }

  achievementList(): Array<AchievementJson & { unlocked: boolean; progress: number }> {
    const p = this.store.profile;
    return [...this.registry.achievements.values()].map((a) => ({
      ...a,
      unlocked: !!p.achievements[a.id],
      progress: Math.min(a.goal, p.stats[a.stat] ?? 0),
    }));
  }

  // ------------------------------------------------------- holiday gifts

  activeEvents(): HolidayWindow[] {
    return this.clock.activeEvents();
  }

  giftKey(w: HolidayWindow, g: HolidayGiftJson): string {
    return `${w.holiday.id}:${w.eventYear}:${g.giftId}`;
  }

  isGiftClaimed(w: HolidayWindow, g: HolidayGiftJson): boolean {
    return this.store.profile.claimedGifts.includes(this.giftKey(w, g));
  }

  /** Claim a gift once per holiday event instance. */
  claimGift(w: HolidayWindow, g: HolidayGiftJson): string | null {
    const active = this.clock.activeEvents().some((a) => a.holiday.id === w.holiday.id && a.eventYear === w.eventYear);
    if (!active || this.isGiftClaimed(w, g)) return null;
    this.store.profile.claimedGifts.push(this.giftKey(w, g));
    const text = this.grant(g, `gift ${g.giftId}`);
    this.bumpStat('giftsClaimed', 1);
    this.store.save();
    this.toast({ kind: 'gift', title: `${g.name} claimed!`, detail: text });
    return text;
  }
}
