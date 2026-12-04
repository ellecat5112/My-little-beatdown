/**
 * Content registries: every character, stage, matchup, achievement, holiday,
 * ladder and story chapter the game knows about — core content first, then
 * addon contributions merged on top (supplementing, never patching core files).
 */
import { compileCharacter, DataError } from './characterLoader';
import { compileStage } from './stageLoader';
import { MatchupChart } from './matchups';
import { missingSprites, ponyFx } from '../render/sheetSprites';
import type {
  AchievementJson, AchievementsJson, ArcadeLadderJson, AtlasJson, CharacterJson, CharacterTemplateJson, EconomyJson, HolidayJson,
  HolidaysJson, MatchupChartJson, PaletteJson, SettingsPresetsJson, StageJson, StoryChapterJson,
} from './schema';
import type { CompiledCharacter, CompiledStage } from '../sim/types';

export type JsonFetcher = (url: string) => Promise<unknown>;

export interface ContentIssue {
  source: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface CoreManifest {
  schema: 'mlb.manifest/1';
  engineVersion: string;
  templates: string[];
  atlases?: string[];
  characters: string[];
  stages: string[];
  data: {
    settingsPresets: string;
    matchups: string;
    achievements: string;
    holidays: string;
    economy: string;
    arcadeLadders: string;
    storyCampaign: string;
  };
}

export class ContentRegistry {
  engineVersion = '0.0.0';
  readonly templates: Record<string, CharacterTemplateJson> = {};
  readonly characters = new Map<string, CompiledCharacter>();
  /** Sprite atlases by id; `imageUrl` is resolved against where the atlas was loaded from. */
  readonly atlases = new Map<string, AtlasJson & { imageUrl: string; origin: string | null }>();
  readonly stages = new Map<string, CompiledStage>();
  readonly matchups = new MatchupChart();
  readonly achievements = new Map<string, AchievementJson & { origin: string | null }>();
  readonly holidays = new Map<string, HolidayJson & { origin: string | null }>();
  readonly arcadeLadders = new Map<string, ArcadeLadderJson & { origin: string | null }>();
  readonly storyChapters = new Map<string, StoryChapterJson & { origin: string | null }>();
  storyCampaign: { id: string; title: string; start: string } = { id: 'none', title: 'None', start: '' };
  economy!: EconomyJson;
  presets!: SettingsPresetsJson;
  readonly issues: ContentIssue[] = [];

  issue(source: string, message: string, severity: 'error' | 'warning' = 'error'): void {
    this.issues.push({ source, message, severity });
  }

  /** Add (or, when `allowOverride`, replace) a character. Throws DataError on invalid data. */
  addCharacter(raw: CharacterJson, origin: string | null, allowOverride = false): CompiledCharacter {
    const compiled = compileCharacter(raw, this.templates, origin, (id) => this.characters.get(id)?.source);
    if (this.characters.has(compiled.id) && !allowOverride) {
      throw new DataError(`character:${compiled.id}`, `duplicate character id (already provided by ${this.characters.get(compiled.id)!.origin ?? 'core'})`);
    }
    this.characters.set(compiled.id, compiled);
    return compiled;
  }

  /** Register a sprite atlas loaded from `url` (its image path is relative to that file). */
  addAtlas(raw: AtlasJson, url: string, origin: string | null, allowOverride = false): void {
    const src = `atlas:${raw?.id ?? '?'}`;
    if (!raw || raw.schema !== 'mlb.atlas/1') throw new DataError(src, 'schema must be "mlb.atlas/1"');
    if (!/^[a-z0-9_-]{2,32}$/.test(raw.id)) throw new DataError(src, 'id must match [a-z0-9_-]{2,32}');
    if (typeof raw.image !== 'string' || !raw.cells || typeof raw.cells !== 'object') throw new DataError(src, 'atlas needs an image and cells');
    for (const [name, cell] of Object.entries(raw.cells)) {
      const r = cell?.rect;
      if (!Array.isArray(r) || r.length !== 4 || r.some((v) => typeof v !== 'number') || r[2] <= 0 || r[3] <= 0) {
        throw new DataError(src, `cell "${name}" needs rect [x, y, w, h]`);
      }
      if (raw.size && (r[0] < 0 || r[1] < 0 || r[0] >= raw.size[0] || r[1] >= raw.size[1])) {
        throw new DataError(src, `cell "${name}" starts outside the ${raw.size[0]}x${raw.size[1]} image`);
      }
    }
    if (this.atlases.has(raw.id) && !allowOverride) throw new DataError(src, 'duplicate atlas id');
    const dir = url.slice(0, url.lastIndexOf('/') + 1);
    this.atlases.set(raw.id, { ...raw, imageUrl: dir + raw.image, origin });
  }

  addStage(raw: StageJson, origin: string | null, allowOverride = false): CompiledStage {
    const compiled = compileStage(raw, origin);
    if (this.stages.has(compiled.id) && !allowOverride) throw new DataError(`stage:${compiled.id}`, 'duplicate stage id');
    this.stages.set(compiled.id, compiled);
    return compiled;
  }

  addPalette(characterId: string, palette: PaletteJson, origin: string | null): void {
    const c = this.characters.get(characterId);
    if (!c) throw new DataError(`palette:${palette?.id}`, `target character "${characterId}" is not loaded`);
    const sheet = c.sprite.type === 'sheet';
    if (!palette || typeof palette.id !== 'string') throw new DataError(`palette:${characterId}`, 'palette needs an id');
    if (sheet ? palette.map !== undefined && typeof palette.map !== 'object' : !Array.isArray(palette.colors) || palette.colors.length < 2) {
      throw new DataError(`palette:${characterId}`, sheet ? 'sheet palettes use a "map" of colour swaps' : 'palette needs a colors array');
    }
    if (c.palettes.some((p) => p.id === palette.id)) throw new DataError(`palette:${palette.id}`, `palette already exists on ${characterId}`);
    c.palettes.push({ ...palette, name: palette.name ?? palette.id, ...(origin ? { origin } : {}) } as PaletteJson);
  }

  addAchievements(data: AchievementsJson, origin: string | null): void {
    for (const a of data.achievements ?? []) {
      if (!a.id || !a.stat || typeof a.goal !== 'number') {
        this.issue(origin ?? 'core', `achievement "${a.id}" needs id, stat and numeric goal`);
        continue;
      }
      if (this.achievements.has(a.id)) {
        this.issue(origin ?? 'core', `duplicate achievement "${a.id}" ignored`, 'warning');
        continue;
      }
      this.achievements.set(a.id, { ...a, origin });
    }
  }

  addHolidays(data: HolidaysJson, origin: string | null): void {
    for (const h of data.holidays ?? []) {
      if (h.id && h.extend) {
        // Add-on gifts for an existing event (e.g. a pony handed out at Nightmare Night).
        const old = this.holidays.get(h.id);
        if (!old) {
          this.issue(origin ?? 'core', `holiday "${h.id}" to extend does not exist`, 'warning');
          continue;
        }
        const have = new Set(old.gifts.map((g) => g.giftId));
        const gifts = (h.gifts ?? []).filter((g) => {
          if (!have.has(g.giftId)) return true;
          this.issue(origin ?? 'core', `duplicate gift "${g.giftId}" for holiday "${h.id}" ignored`, 'warning');
          return false;
        });
        this.holidays.set(h.id, { ...old, gifts: [...old.gifts, ...gifts] });
        continue;
      }
      if (!h.id || !(h.start || h.rule || h.dates)) {
        this.issue(origin ?? 'core', `holiday "${h.id}" needs start/end, rule or dates`);
        continue;
      }
      if (this.holidays.has(h.id)) {
        this.issue(origin ?? 'core', `duplicate holiday "${h.id}" ignored`, 'warning');
        continue;
      }
      this.holidays.set(h.id, { ...h, origin });
    }
  }

  addMatchups(chart: MatchupChartJson, origin: string | null): void {
    for (const w of this.matchups.merge(chart, origin ?? 'core')) this.issue(origin ?? 'core', w, 'warning');
  }

  addArcadeLadders(data: { ladders: ArcadeLadderJson[] }, origin: string | null): void {
    for (const l of data.ladders ?? []) {
      if (this.arcadeLadders.has(l.id)) {
        this.issue(origin ?? 'core', `duplicate arcade ladder "${l.id}" ignored`, 'warning');
        continue;
      }
      this.arcadeLadders.set(l.id, { ...l, origin });
    }
  }

  addStoryChapters(data: { chapters: StoryChapterJson[] }, origin: string | null): void {
    for (const c of data.chapters ?? []) {
      if (this.storyChapters.has(c.id)) {
        this.issue(origin ?? 'core', `duplicate story chapter "${c.id}" ignored`, 'warning');
        continue;
      }
      this.storyChapters.set(c.id, { ...c, origin });
    }
  }

  /** Post-load cross checks (e.g. ladders referencing missing characters). */
  validateReferences(): void {
    for (const l of this.arcadeLadders.values()) {
      for (const s of l.stages) {
        if (!this.characters.has(s.opponent)) this.issue(l.origin ?? 'core', `ladder "${l.id}" references missing character "${s.opponent}"`, 'warning');
        if (!this.stages.has(s.stage)) this.issue(l.origin ?? 'core', `ladder "${l.id}" references missing stage "${s.stage}"`, 'warning');
      }
    }
    for (const st of this.stages.values()) {
      for (const l of st.layouts) {
        for (const h of l.hazards) {
          if (!h.sprites) continue;
          const atlas = this.atlases.get(h.sprites.atlas);
          if (!atlas) {
            this.issue(st.origin ?? 'core', `stage "${st.id}" hazard "${h.id}" uses unknown atlas "${h.sprites.atlas}"`);
            continue;
          }
          for (const n of [...h.sprites.idle, ...(h.sprites.warn ?? []), ...(h.sprites.active ?? [])]) {
            if (!atlas.cells[n] && !ponyFx(n)) this.issue(st.origin ?? 'core', `stage "${st.id}" hazard "${h.id}": atlas "${atlas.id}" has no cell "${n}"`);
          }
        }
      }
    }
    for (const c of this.characters.values()) {
      if (c.sprite.type === 'sheet') {
        const atlas = this.atlases.get(c.sprite.atlas);
        if (!atlas) this.issue(c.origin ?? 'core', `character "${c.id}" uses unknown atlas "${c.sprite.atlas}"`);
        else for (const m of missingSprites(c, atlas)) this.issue(c.origin ?? 'core', `character "${c.id}": ${m}`);
      }
      for (const g of c.groups) {
        if (!this.matchups.groups.has(g)) this.issue(c.origin ?? 'core', `character "${c.id}" uses undeclared group "${g}"`, 'warning');
      }
    }
  }

  characterList(): CompiledCharacter[] {
    return [...this.characters.values()];
  }
}

/** Load all bundled (read-only) engine content. */
export async function loadCoreContent(registry: ContentRegistry, fetchJson: JsonFetcher, base = 'assets/'): Promise<void> {
  const manifest = (await fetchJson(`${base}manifest.json`)) as CoreManifest;
  registry.engineVersion = manifest.engineVersion;
  for (const t of manifest.templates) {
    const tpl = (await fetchJson(base + t)) as CharacterTemplateJson;
    registry.templates[tpl.id] = tpl;
  }
  for (const a of manifest.atlases ?? []) {
    try {
      registry.addAtlas((await fetchJson(base + a)) as AtlasJson, base + a, null);
    } catch (e) {
      registry.issue(a, (e as Error).message);
    }
  }
  const d = manifest.data;
  registry.presets = (await fetchJson(base + d.settingsPresets)) as SettingsPresetsJson;
  registry.economy = (await fetchJson(base + d.economy)) as EconomyJson;
  registry.addMatchups((await fetchJson(base + d.matchups)) as MatchupChartJson, null);
  for (const c of manifest.characters) {
    try {
      registry.addCharacter((await fetchJson(base + c)) as CharacterJson, null);
    } catch (e) {
      registry.issue(c, (e as Error).message);
    }
  }
  for (const s of manifest.stages) {
    try {
      registry.addStage((await fetchJson(base + s)) as StageJson, null);
    } catch (e) {
      registry.issue(s, (e as Error).message);
    }
  }
  registry.addAchievements((await fetchJson(base + d.achievements)) as AchievementsJson, null);
  registry.addHolidays((await fetchJson(base + d.holidays)) as HolidaysJson, null);
  registry.addArcadeLadders((await fetchJson(base + d.arcadeLadders)) as { ladders: ArcadeLadderJson[] }, null);
  const story = (await fetchJson(base + d.storyCampaign)) as { campaign: ContentRegistry['storyCampaign']; chapters: StoryChapterJson[] };
  registry.storyCampaign = story.campaign;
  registry.addStoryChapters(story, null);
}
