/**
 * Persistent save profile stored in the user data folder
 * (<userData>/saves/profile.json). Never inside the install directory.
 */
import { USER_FILES, type MlbHostApi } from '../../../shared/host-api';

export const PROFILE_VERSION = 1;

export interface SaveProfile {
  version: number;
  currency: number;
  unlockedCharacters: string[];
  /** "character:palette" */
  unlockedPalettes: string[];
  unlockedItems: string[];
  achievements: Record<string, { unlockedAt: string }>;
  stats: Record<string, number>;
  arcade: Record<string, { clears: number; bestScore: number; bestRank: string }>;
  story: { completed: string[]; current: string | null };
  /** "holidayId:eventYear:giftId" */
  claimedGifts: string[];
  lastWinDay: string | null;
  transactions: Array<{ t: string; amount: number; reason: string; balance: number }>;
  addons: { disabled: string[] };
  createdAt: string;
  updatedAt: string;
}

export function defaultProfile(startingBalance: number): SaveProfile {
  const now = new Date().toISOString();
  return {
    version: PROFILE_VERSION,
    currency: startingBalance,
    unlockedCharacters: [],
    unlockedPalettes: [],
    unlockedItems: [],
    achievements: {},
    stats: {},
    arcade: {},
    story: { completed: [], current: null },
    claimedGifts: [],
    lastWinDay: null,
    transactions: [],
    addons: { disabled: [] },
    createdAt: now,
    updatedAt: now,
  };
}

/** Fill missing fields from defaults (forward-compatible migration). */
export function migrateProfile(raw: unknown, startingBalance: number): SaveProfile {
  const base = defaultProfile(startingBalance);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<SaveProfile>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : d);
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return {
    ...base,
    ...r,
    version: PROFILE_VERSION,
    currency: num(r.currency, base.currency),
    unlockedCharacters: strs(r.unlockedCharacters),
    unlockedPalettes: strs(r.unlockedPalettes),
    unlockedItems: strs(r.unlockedItems),
    claimedGifts: strs(r.claimedGifts),
    achievements: r.achievements && typeof r.achievements === 'object' ? r.achievements : {},
    stats: r.stats && typeof r.stats === 'object' ? r.stats : {},
    arcade: r.arcade && typeof r.arcade === 'object' ? r.arcade : {},
    story: { completed: strs(r.story?.completed), current: typeof r.story?.current === 'string' ? r.story.current : null },
    transactions: Array.isArray(r.transactions) ? r.transactions.slice(-100) : [],
    addons: { disabled: strs(r.addons?.disabled) },
  };
}

export class ProfileStore {
  profile: SaveProfile;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners: Array<(p: SaveProfile) => void> = [];

  constructor(private readonly host: MlbHostApi | null, startingBalance: number) {
    this.profile = defaultProfile(startingBalance);
  }

  async load(startingBalance: number): Promise<void> {
    const raw = this.host ? await this.host.readUserJson(USER_FILES.profile) : null;
    this.profile = migrateProfile(raw, startingBalance);
    if (!raw) await this.saveNow();
  }

  onChange(fn: (p: SaveProfile) => void): void {
    this.listeners.push(fn);
  }

  /** Mark dirty; writes are coalesced so rapid changes cost one disk write. */
  save(): void {
    this.profile.updatedAt = new Date().toISOString();
    for (const l of this.listeners) l(this.profile);
    if (!this.host) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.saveNow(), 250);
  }

  async saveNow(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.host) await this.host.writeUserJson(USER_FILES.profile, this.profile);
  }
}
