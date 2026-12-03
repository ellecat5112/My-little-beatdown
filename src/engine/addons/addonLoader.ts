/**
 * AddonLoader: discovers addon packs in the external user `/addons` folder,
 * validates manifests, resolves dependencies, then lets each pack SUPPLEMENT
 * the content registries and register hooks. A broken addon is reported and
 * skipped; it never prevents the game (or other addons) from loading.
 */
import type { AddonListing } from '../../../shared/host-api';
import type {
  AtlasJson,
  AchievementsJson, AddonManifestJson, ArcadeLadderJson, CharacterJson, HolidaysJson, MatchupChartJson, PaletteJson,
  StageJson, StoryChapterJson,
} from '../data/schema';
import type { ContentRegistry, JsonFetcher } from '../data/registry';
import { HOOK_NAMES, type HookName, type HookRegistry } from './hooks';
import { isValidRange, parseVersion, satisfies } from './semver';

export type AddonStatus = 'loaded' | 'partial' | 'disabled' | 'error';

export interface AddonRecord {
  folder: string;
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  status: AddonStatus;
  errors: string[];
  warnings: string[];
  contributed: {
    characters: string[];
    stages: string[];
    palettes: string[];
    atlases: string[];
    achievements: number;
    holidays: number;
    ladders: number;
    chapters: number;
    matchups: number;
    hooks: number;
  };
}

/** API object handed to addon scripts. */
export interface AddonApi {
  engineVersion: string;
  addonId: string;
  log(msg: string): void;
  hooks: { on(name: HookName, fn: (ctx: never) => unknown): void; names: HookName[] };
}

export type ModuleImporter = (url: string) => Promise<{ default?: (api: AddonApi) => unknown }>;

const ID_RE = /^[a-z0-9][a-z0-9_-]{1,47}$/;

export function validateManifest(m: unknown, engineVersion: string): string[] {
  const errs: string[] = [];
  if (!m || typeof m !== 'object') return ['addon.json must be a JSON object'];
  const a = m as Partial<AddonManifestJson>;
  if (a.schema !== 'mlb.addon/1') errs.push('schema must be "mlb.addon/1"');
  if (typeof a.id !== 'string' || !ID_RE.test(a.id)) errs.push('id must be lowercase letters/digits/-/_ (2-48 chars)');
  if (typeof a.name !== 'string' || a.name.trim() === '') errs.push('name is required');
  if (typeof a.version !== 'string' || !parseVersion(a.version)) errs.push('version must be semver (e.g. 1.0.0)');
  if (typeof a.engine !== 'string' || !isValidRange(a.engine)) errs.push('engine must be a semver range (e.g. ">=0.1.0 <1.0.0")');
  else if (!satisfies(engineVersion, a.engine)) errs.push(`requires engine ${a.engine} but this is ${engineVersion}`);
  if (a.dependencies !== undefined) {
    if (typeof a.dependencies !== 'object' || a.dependencies === null) errs.push('dependencies must be an object');
    else for (const [dep, r] of Object.entries(a.dependencies)) if (!isValidRange(String(r))) errs.push(`dependency ${dep} has invalid range "${r}"`);
  }
  if (!a.contributes || typeof a.contributes !== 'object') errs.push('contributes object is required');
  else {
    const c = a.contributes;
    const arr = (k: string, v: unknown) => {
      if (v !== undefined && (!Array.isArray(v) || v.some((x) => typeof x !== 'string'))) errs.push(`contributes.${k} must be an array of paths`);
    };
    arr('characters', c.characters);
    arr('stages', c.stages);
    arr('scripts', c.scripts);
    arr('atlases', c.atlases);
    if (c.palettes !== undefined && (!Array.isArray(c.palettes) || c.palettes.some((p) => !p || typeof p.character !== 'string' || typeof p.file !== 'string'))) {
      errs.push('contributes.palettes must be [{ character, file }]');
    }
    const paths = [...(c.characters ?? []), ...(c.stages ?? []), ...(c.scripts ?? []), ...(c.atlases ?? []), ...(c.palettes ?? []).map((p) => p.file),
      c.matchups, c.achievements, c.holidays, c.arcadeLadders, c.storyChapters].filter((p): p is string => typeof p === 'string');
    for (const p of paths) if (p.includes('..') || p.startsWith('/') || /^[a-z]+:/i.test(p)) errs.push(`path "${p}" must be relative to the addon folder`);
  }
  return errs;
}

function emptyRecord(folder: string): AddonRecord {
  return {
    folder, id: folder, name: folder, version: '?', author: '', description: '', status: 'error', errors: [], warnings: [],
    contributed: { characters: [], stages: [], palettes: [], atlases: [], achievements: 0, holidays: 0, ladders: 0, chapters: 0, matchups: 0, hooks: 0 },
  };
}

/** Topologically order addons by dependencies. Unresolvable ones get errors. */
export function orderByDependencies(
  manifests: Map<string, AddonManifestJson>,
  records: Map<string, AddonRecord>,
): string[] {
  const order: string[] = [];
  const state = new Map<string, 0 | 1 | 2>();
  const visit = (id: string, chain: string[]): boolean => {
    const s = state.get(id);
    if (s === 2) return true;
    if (s === 1) {
      records.get(id)!.errors.push(`dependency cycle: ${[...chain, id].join(' -> ')}`);
      return false;
    }
    state.set(id, 1);
    const m = manifests.get(id)!;
    let ok = true;
    for (const [dep, range] of Object.entries(m.dependencies ?? {})) {
      const dm = manifests.get(dep);
      if (!dm) {
        records.get(id)!.errors.push(`missing dependency "${dep}" (${range})`);
        ok = false;
        continue;
      }
      if (!satisfies(dm.version, range)) {
        records.get(id)!.errors.push(`dependency "${dep}" is ${dm.version}, needs ${range}`);
        ok = false;
        continue;
      }
      if (!visit(dep, [...chain, id])) {
        if (!records.get(id)!.errors.some((e) => e.includes(dep))) records.get(id)!.errors.push(`dependency "${dep}" failed to load`);
        ok = false;
      }
    }
    state.set(id, 2);
    if (ok) order.push(id);
    return ok;
  };
  for (const id of [...manifests.keys()].sort()) visit(id, []);
  return order;
}

export class AddonLoader {
  readonly records: AddonRecord[] = [];

  constructor(
    private readonly registry: ContentRegistry,
    private readonly hooks: HookRegistry,
    private readonly fetchJson: JsonFetcher,
    private readonly importModule: ModuleImporter,
    private readonly logger: (msg: string) => void = (m) => console.info(m),
  ) {}

  async loadAll(listings: AddonListing[], disabled: ReadonlySet<string>): Promise<AddonRecord[]> {
    const manifests = new Map<string, AddonManifestJson>();
    const byId = new Map<string, AddonRecord>();
    const baseUrls = new Map<string, string>();

    for (const l of listings) {
      const rec = emptyRecord(l.folder);
      this.records.push(rec);
      if (l.folder.startsWith('_') || l.folder.startsWith('.')) {
        rec.status = 'disabled';
        rec.warnings.push('folder name starts with "_" (disabled)');
        continue;
      }
      if (!l.manifest) {
        rec.errors.push(l.manifestError ?? 'addon.json could not be read');
        continue;
      }
      const m = l.manifest as AddonManifestJson;
      rec.id = typeof m.id === 'string' ? m.id : l.folder;
      rec.name = typeof m.name === 'string' ? m.name : l.folder;
      rec.version = typeof m.version === 'string' ? m.version : '?';
      rec.author = m.author ?? '';
      rec.description = m.description ?? '';
      const errs = validateManifest(m, this.registry.engineVersion);
      if (errs.length) {
        rec.errors.push(...errs);
        continue;
      }
      if (disabled.has(m.id)) {
        rec.status = 'disabled';
        continue;
      }
      if (manifests.has(m.id)) {
        rec.errors.push(`duplicate addon id "${m.id}" (also in folder ${baseUrls.get(m.id)})`);
        continue;
      }
      manifests.set(m.id, m);
      byId.set(m.id, rec);
      baseUrls.set(m.id, l.baseUrl);
    }

    const order = orderByDependencies(manifests, byId);
    for (const id of order) await this.loadOne(manifests.get(id)!, byId.get(id)!, baseUrls.get(id)!);
    for (const [id, rec] of byId) if (!order.includes(id) && rec.status !== 'disabled') rec.status = 'error';
    this.registry.validateReferences();
    return this.records;
  }

  private async loadOne(m: AddonManifestJson, rec: AddonRecord, base: string): Promise<void> {
    const c = m.contributes;
    const overrides = new Set(m.overrides ?? []);
    const attempt = async (what: string, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (e) {
        rec.errors.push(`${what}: ${(e as Error).message}`);
      }
    };
    // Atlases first: characters and stages reference their cells.
    for (const p of c.atlases ?? []) {
      await attempt(p, async () => {
        const raw = (await this.fetchJson(base + p)) as AtlasJson;
        this.registry.addAtlas(raw, base + p, m.id, overrides.has(`atlas:${raw?.id}`));
        rec.contributed.atlases.push(raw.id);
      });
    }
    for (const p of c.characters ?? []) {
      await attempt(p, async () => {
        const raw = (await this.fetchJson(base + p)) as CharacterJson;
        const ch = this.registry.addCharacter(raw, m.id, overrides.has(`character:${raw?.id}`));
        rec.contributed.characters.push(ch.id);
      });
    }
    for (const p of c.stages ?? []) {
      await attempt(p, async () => {
        const raw = (await this.fetchJson(base + p)) as StageJson;
        const st = this.registry.addStage(raw, m.id, overrides.has(`stage:${raw?.id}`));
        rec.contributed.stages.push(st.id);
      });
    }
    for (const p of c.palettes ?? []) {
      await attempt(p.file, async () => {
        const pal = (await this.fetchJson(base + p.file)) as PaletteJson;
        this.registry.addPalette(p.character, pal, m.id);
        rec.contributed.palettes.push(`${p.character}:${pal.id}`);
      });
    }
    if (c.matchups) {
      await attempt(c.matchups, async () => {
        const chart = (await this.fetchJson(base + c.matchups)) as MatchupChartJson;
        this.registry.addMatchups(chart, m.id);
        rec.contributed.matchups = (chart.relationships ?? []).length;
      });
    }
    if (c.achievements) {
      await attempt(c.achievements, async () => {
        const before = this.registry.achievements.size;
        this.registry.addAchievements((await this.fetchJson(base + c.achievements)) as AchievementsJson, m.id);
        rec.contributed.achievements = this.registry.achievements.size - before;
      });
    }
    if (c.holidays) {
      await attempt(c.holidays, async () => {
        const before = this.registry.holidays.size;
        this.registry.addHolidays((await this.fetchJson(base + c.holidays)) as HolidaysJson, m.id);
        rec.contributed.holidays = this.registry.holidays.size - before;
      });
    }
    if (c.arcadeLadders) {
      await attempt(c.arcadeLadders, async () => {
        const before = this.registry.arcadeLadders.size;
        this.registry.addArcadeLadders((await this.fetchJson(base + c.arcadeLadders)) as { ladders: ArcadeLadderJson[] }, m.id);
        rec.contributed.ladders = this.registry.arcadeLadders.size - before;
      });
    }
    if (c.storyChapters) {
      await attempt(c.storyChapters, async () => {
        const before = this.registry.storyChapters.size;
        this.registry.addStoryChapters((await this.fetchJson(base + c.storyChapters)) as { chapters: StoryChapterJson[] }, m.id);
        rec.contributed.chapters = this.registry.storyChapters.size - before;
      });
    }
    for (const s of c.scripts ?? []) {
      await attempt(s, async () => {
        const mod = await this.importModule(base + s);
        if (typeof mod.default !== 'function') throw new Error('script must `export default function register(api)`');
        const before = this.hooks.count();
        const api: AddonApi = {
          engineVersion: this.registry.engineVersion,
          addonId: m.id,
          log: (msg) => this.logger(`[addon:${m.id}] ${msg}`),
          hooks: { on: (name, fn) => this.hooks.on(name, fn as never, m.id), names: HOOK_NAMES },
        };
        await mod.default(api);
        rec.contributed.hooks += this.hooks.count() - before;
      });
    }
    rec.status = rec.errors.length === 0 ? 'loaded' : 'partial';
    this.logger(`[addons] ${m.id}@${m.version}: ${rec.status}`);
  }
}
