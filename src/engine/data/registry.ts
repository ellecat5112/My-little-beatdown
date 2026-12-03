/**
 * Content registries: every character, stage, matchup, achievement, holiday,
 * ladder and story chapter the game knows about — core content first, then
 * addon contributions merged on top (supplementing, never patching core files).
 */
import { compileCharacter, DataError } from './characterLoader';
import { compileStage } from './stageLoader';
import { MatchupChart } from './matchups';
import type {
  AchievementJson, AchievementsJson, ArcadeLadderJson, CharacterJson, CharacterTemplateJson, EconomyJson, HolidayJson,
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
    const compiled = compileCharacter(raw, this.templates, origin);
    if (this.characters.has(compiled.id) && !allowOverride) {
      throw new DataError(`character:${compiled.id}`, `duplicate character id (already provided by ${this.characters.get(compiled.id)!.origin ?? 'core'})`);
    }
    this.characters.set(compiled.id, compiled);
    return compiled;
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
    if (!palette || typeof palette.id !== 'string' || !Array.isArray(palette.colors) || palette.colors.length < 2) {
      throw new DataError(`palette:${characterId}`, 'palette needs an id and a colors array');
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
    for (const c of this.characters.values()) {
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
