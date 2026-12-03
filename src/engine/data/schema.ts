/**
 * Raw JSON data schemas (what designers and addon authors write).
 *
 * Units in data files are human friendly (pixels, pixels/frame, frames,
 * multipliers as decimals). The loaders convert them once into fixed-point
 * integers for the deterministic simulation (see data/characterLoader.ts).
 *
 * Coordinate convention for boxes: [x, y, w, h] relative to the fighter's
 * feet origin while facing RIGHT; y grows downward so boxes above the ground
 * use negative y (e.g. a standing hurtbox is [-7, -28, 14, 28]).
 */

export type BoxJson = [number, number, number, number];
export type Vec2Json = [number, number];

// ---------------------------------------------------------------- characters

export interface StatsJson {
  maxHp: number;
  /** 100 = average. Heavier fighters take less knockback/launch. */
  weight: number;
  walkSpeed: number;
  backWalkSpeed: number;
  dashSpeed: number;
  dashFrames: number;
  backdashSpeed: number;
  backdashFrames: number;
  /** Upward launch speed of a jump (px/frame, positive = up). */
  jumpVelocity: number;
  jumpForwardSpeed: number;
  gravity: number;
  maxFallSpeed: number;
  airJumps: number;
  airDashes: number;
  airDashSpeed: number;
  airDashFrames: number;
  wallJump: boolean;
  wallCling: boolean;
  /** Optional flight / hover movement mode. */
  flight?: FlightJson | null;
  pushWidth: number;
  /** Damage dealt multiplier (1.0 = normal). */
  attack?: number;
  /** Damage taken multiplier (1.0 = normal). */
  defense?: number;
}

export interface FlightJson {
  mode: 'hover' | 'flight';
  /** Resource id consumed while flying (optional). */
  fuelResource?: string;
  fuelPerFrame?: number;
  speed: number;
  /** Max frames of hover without fuel resource. */
  maxFrames?: number;
}

export interface ResourceJson {
  id: string;
  name: string;
  kind: 'meter' | 'stacks' | 'fuel' | 'gauge';
  max: number;
  start: number;
  regenPerFrame?: number;
  decayPerFrame?: number;
  segments?: number;
  color?: string;
  /** Resource gained when this fighter's attack hits / is blocked / when hurt. */
  gainOnHit?: number;
  gainOnBlock?: number;
  gainOnHurt?: number;
}

export interface ProceduralBuildJson {
  /** Limb thickness 2..4 px. */
  bulk?: number;
  headSize?: number;
  hair?: 'spiky' | 'long' | 'bald' | 'hood' | 'ponytail' | 'crest';
  accessory?: 'scarf' | 'belt' | 'cape' | 'none';
  /** Height adjustment in px (-3..+2). */
  height?: number;
}

export type SpriteJson =
  | { type: 'procedural'; build?: ProceduralBuildJson }
  | {
      type: 'sheet';
      /** Indexed-color sheet image; pixels are matched against the base palette. */
      image: string;
      cells: Record<string, { rect: BoxJson; pivot?: Vec2Json }>;
    };

export interface PaletteJson {
  id: string;
  name: string;
  /** Index 0 is transparent. Procedural sprites use 8 entries:
   * 0 transparent, 1 outline, 2 skin, 3 primary, 4 primary shade,
   * 5 secondary, 6 eyes/accent, 7 highlight. */
  colors: string[];
  lockedByDefault?: boolean;
  unlockCost?: number;
}

export interface AnimFrameJson {
  sprite: string;
  ticks: number;
  pivot?: Vec2Json;
  offset?: Vec2Json;
  hurt?: BoxJson[];
  hit?: BoxJson[];
  push?: BoxJson | null;
  throw?: BoxJson[];
  armor?: boolean;
  guardPoint?: boolean;
  invuln?: boolean;
  /** Hits with different groups can each connect once (multi-hit moves). */
  hitGroup?: number;
  /** Set velocity at the start of this frame (px/frame, x forward-relative). */
  velocity?: Vec2Json;
  spawn?: string;
  sfx?: string;
  vfx?: string;
}

export interface AnimJson {
  loop?: boolean;
  loopFrom?: number;
  frames: AnimFrameJson[];
}

export type GuardType = 'high' | 'low' | 'mid' | 'overhead' | 'unblockable';
export type SparkType = 'light' | 'medium' | 'heavy' | 'special' | 'super';

export interface HitJson {
  damage: number;
  chip?: number;
  minDamage?: number;
  hitstun: number;
  blockstun: number;
  hitstop?: number;
  guard?: GuardType;
  pushback?: number;
  /** Launch vector (px/frame, x away from attacker, y positive = up). */
  launch?: Vec2Json | null;
  /** Launch vector used when the defender is already airborne. */
  airLaunch?: Vec2Json | null;
  knockdown?: 'soft' | 'hard' | false;
  groundBounce?: boolean;
  wallBounce?: boolean;
  otg?: boolean;
  juggleCost?: number;
  meterGain?: number;
  spark?: SparkType;
  sfx?: string;
  shake?: number;
  airUnblockable?: boolean;
}

export type CancelLevel = 'normal' | 'command' | 'special' | 'super' | 'awakening';

export interface ThrowJson {
  techWindow: number;
  damage: number;
  launch?: Vec2Json;
  /** Frames the victim is held before damage applies. */
  holdFrames?: number;
  /** Throw direction: forward or back (swap sides). */
  direction?: 'forward' | 'back';
}

export interface MoveStateJson {
  kind: 'normal' | 'command' | 'special' | 'super' | 'awakening' | 'throw' | 'stance' | 'parry';
  posture: 'stand' | 'crouch' | 'air';
  anim: string;
  hit?: HitJson;
  /** Per-hit-group overrides for multi-hit moves (index = hitGroup). */
  hits?: HitJson[];
  /** Cancel levels (or explicit state names) allowed after this move connects. */
  cancels?: string[];
  /** Explicit target-combo routes (state names) allowed on hit/block. */
  chain?: string[];
  whiffCancel?: boolean;
  jumpCancel?: boolean;
  cost?: { resource: string; amount: number };
  /** Inclusive frame range (state frames) of full invulnerability. */
  invuln?: Vec2Json;
  armorHits?: number;
  physics?: 'ground' | 'air' | 'keep';
  friction?: number;
  gravity?: number;
  landing?: string;
  next?: string;
  onGuardPoint?: string;
  throw?: ThrowJson;
  afterimage?: boolean;
  superFreeze?: number;
  requiresAwakening?: boolean;
}

export interface CommandJson {
  name: string;
  /** e.g. "236L", "623H", "[4]6M", "214S", "66", "2L", "6H", "j.L", "L+M". */
  input: string;
  state: string;
  priority?: number;
  requiresAwakening?: boolean;
}

export interface ProjectileJson {
  anim: string;
  speed: Vec2Json;
  life: number;
  durability: number;
  gravity?: number;
  spawnOffset: Vec2Json;
  hitbox: BoxJson;
  hit: HitJson;
  trail?: boolean;
}

export type AwakeningTrigger =
  | { type: 'meter'; resource: string; cost: number }
  | { type: 'lowHp'; thresholdPercent: number }
  | { type: 'stacks'; resource: string; amount: number };

export interface AwakeningJson {
  name: string;
  description: string;
  mode: 'install' | 'boost' | 'stance';
  trigger: AwakeningTrigger;
  /** 0 = lasts the rest of the round. */
  durationFrames: number;
  palette: string;
  statOverrides?: Partial<StatsJson>;
  damageMultiplier?: number;
  meterGainMultiplier?: number;
  stateOverrides?: Record<string, string>;
  superFreeze?: number;
  invulnFrames?: number;
  auraColor?: string;
}

export interface RadarJson {
  power: number;
  speed: number;
  range: number;
  defense: number;
  technique: number;
}

export interface CharacterJson {
  schema: 'mlb.character/1';
  id: string;
  name: string;
  /** Template id to inherit animations/states/commands from (e.g. "base_humanoid"). */
  extends?: string;
  title?: string;
  description?: string;
  groups: string[];
  lockedByDefault: boolean;
  unlockCost: number;
  radar?: RadarJson;
  stats: StatsJson;
  resources?: ResourceJson[];
  sprite: SpriteJson;
  palettes: PaletteJson[];
  animations: Record<string, AnimJson>;
  states: Record<string, MoveStateJson>;
  commands: CommandJson[];
  projectiles?: Record<string, ProjectileJson>;
  awakening?: AwakeningJson;
  /** Default boxes used when animation frames omit them. */
  defaultBoxes?: { stand: BoxJson; crouch: BoxJson; air: BoxJson; push: BoxJson; crouchPush: BoxJson };
  cpu?: { pokes?: string[]; antiAir?: string[]; combos?: string[][]; zoning?: string[] };
}

/** Partial character used for templates (`extends`). */
export type CharacterTemplateJson = Partial<Omit<CharacterJson, 'schema' | 'stats'>> & {
  schema: 'mlb.character-template/1';
  id: string;
  stats?: Partial<StatsJson>;
};

// --------------------------------------------------------------------- stages

export interface LayerJson {
  id: string;
  /** 0 = fixed to screen, 1000 = moves with the floor (permille). */
  parallax: number;
  kind: 'gradient' | 'mountains' | 'skyline' | 'pillars' | 'floor' | 'particles' | 'image' | 'stars' | 'clouds';
  colors: string[];
  y?: number;
  height?: number;
  seed?: number;
  /** Auto-scroll speed in px/second when animated parallax is enabled. */
  scroll?: number;
  /** Animated effect (flicker, drift). Disabled by the "static parallax" setting. */
  animated?: boolean;
  image?: string;
  foreground?: boolean;
}

export interface HazardJson {
  id: string;
  name: string;
  type: 'timed' | 'proximity';
  x: number;
  /** Timed: cycle length; proximity: cooldown after triggering. */
  period: number;
  offset?: number;
  /** Proximity trigger radius (px). */
  radius?: number;
  telegraph: number;
  active: number;
  box: BoxJson;
  hit: HitJson;
  sfxWarn?: string;
  sfxActive?: string;
  color?: string;
}

export interface InteractableJson {
  id: string;
  name: string;
  x: number;
  y?: number;
  box: BoxJson;
  /** Zone where a fighter can press Interact. */
  zone: BoxJson;
  hp: number;
  /** throw: launch a prop at the opponent; vault: leap over; launch: stage bounce. */
  action: 'throw' | 'vault' | 'launch';
  meterCost?: number;
  hit?: HitJson;
  respawn?: number;
  color?: string;
}

export interface TransitionJson {
  id: string;
  side: 'left' | 'right';
  toLayout: string;
  /** Minimum horizontal launch speed (px/frame) into the wall to trigger. */
  minSpeed: number;
  damage: number;
  sequenceFrames: number;
}

export interface StageLayoutJson {
  id: string;
  name: string;
  width: number;
  groundY: number;
  layers: LayerJson[];
  hazards?: HazardJson[];
  interactables?: InteractableJson[];
  transitions?: TransitionJson[];
  music?: string;
}

export interface StageJson {
  schema: 'mlb.stage/1';
  id: string;
  name: string;
  description?: string;
  lockedByDefault?: boolean;
  unlockCost?: number;
  initialLayout: string;
  layouts: StageLayoutJson[];
  startDistance: number;
}

// ------------------------------------------------------------ matchup chart

export interface GroupJson {
  id: string;
  name: string;
  color: string;
  icon?: string;
  description?: string;
}

export interface AdvantageBonusJson {
  /** Multipliers as decimals (1.08 = +8%). */
  damage: number;
  meterGain: number;
  /** Chip damage taken multiplier for the advantaged side when blocking. */
  chipTaken: number;
}

export interface MatchupChartJson {
  schema: 'mlb.matchups/1';
  groups: GroupJson[];
  bonuses: Record<string, AdvantageBonusJson>;
  relationships: Array<{ attacker: string; defender: string; bonus: string; note?: string }>;
}

// ---------------------------------------------------------------- settings

export interface PresetJson {
  id: string;
  name: string;
  description: string;
  graphics: Record<string, unknown>;
}

export interface SettingsPresetsJson {
  schema: 'mlb.settings-presets/1';
  defaultPreset: string;
  presets: PresetJson[];
  autoDetect: {
    /** Average frame-time thresholds (ms) for the benchmark probe. */
    ultraMaxMs: number;
    balancedMaxMs: number;
    laptopMaxMs: number;
  };
}

// ----------------------------------------------------- economy & calendar

export interface RewardJson {
  type: 'currency' | 'character' | 'palette' | 'stage' | 'achievement' | 'item';
  amount?: number;
  id?: string;
  character?: string;
}

export interface AchievementJson {
  id: string;
  name: string;
  description: string;
  hidden?: boolean;
  /** Profile stat counter to watch, compared with `goal`. */
  stat: string;
  goal: number;
  reward?: RewardJson;
  category?: string;
}

export interface AchievementsJson {
  schema: 'mlb.achievements/1';
  achievements: AchievementJson[];
}

export interface HolidayGiftJson extends RewardJson {
  giftId: string;
  name: string;
}

export interface HolidayJson {
  id: string;
  name: string;
  /** Recurring window: "MM-DD". May wrap the year end. */
  start?: string;
  end?: string;
  /** Moving holidays: e.g. { "month": 11, "weekday": 4, "nth": 4, "days": 2 }. */
  rule?: { month: number; weekday: number; nth: number; days: number };
  /** Explicit per-year windows, e.g. { "2027": ["02-06", "02-12"] }. */
  dates?: Record<string, [string, string]>;
  banner: { text: string; color: string; accent?: string };
  modifiers?: { currencyMultiplier?: number; stageTint?: string; snow?: boolean };
  gifts: HolidayGiftJson[];
}

export interface HolidaysJson {
  schema: 'mlb.holidays/1';
  holidays: HolidayJson[];
}

export interface EconomyJson {
  schema: 'mlb.economy/1';
  currencyName: string;
  currencySymbol: string;
  startingBalance: number;
  rewards: {
    matchComplete: number;
    matchWin: number;
    perfectRound: number;
    comboBonusPerHitOver10: number;
    awakeningFinish: number;
    firstWinOfDay: number;
    arcadeClear: number;
    storyChapter: number;
  };
  wager: { minStake: number; maxStake: number; payoutMultiplier: number };
}

// ----------------------------------------------------------- arcade / story

export interface ArcadeLadderJson {
  id: string;
  name: string;
  description?: string;
  stages: Array<{
    opponent: string;
    palette?: string;
    stage: string;
    difficulty: number;
    rivalCallout?: string;
    modifiers?: Record<string, unknown>;
  }>;
  clearReward?: RewardJson;
}

export interface StoryChapterJson {
  id: string;
  title: string;
  requires?: string[];
  next?: string[];
  beatsBefore?: Array<{ speaker: string; text: string; portrait?: string }>;
  fight?: {
    player: string;
    playerPalette?: string;
    opponent: string;
    opponentPalette?: string;
    stage: string;
    difficulty: number;
    modifiers?: { startingMeter?: number; opponentAwakened?: boolean; hazardIntensity?: number };
  };
  beatsAfter?: Array<{ speaker: string; text: string; portrait?: string }>;
  reward?: RewardJson;
}

// -------------------------------------------------------------------- addons

export interface AddonManifestJson {
  schema: 'mlb.addon/1';
  id: string;
  name: string;
  version: string;
  author?: string;
  description?: string;
  /** Semver range of supported engine versions, e.g. ">=0.1.0 <1.0.0". */
  engine: string;
  dependencies?: Record<string, string>;
  /** Content ids this addon is allowed to replace (e.g. "character:ember"). */
  overrides?: string[];
  contributes: {
    characters?: string[];
    stages?: string[];
    palettes?: Array<{ character: string; file: string }>;
    matchups?: string;
    achievements?: string;
    holidays?: string;
    arcadeLadders?: string;
    storyChapters?: string;
    scripts?: string[];
  };
}
