/**
 * Compiled (fixed-point) definitions and the serializable world state.
 *
 * RULE: everything inside `WorldState` must be plain data made only of
 * integers, booleans, strings and arrays/objects of those. That is what makes
 * `structuredClone` snapshots, checksums and rollback exact.
 */
import type { CharacterJson, HazardSpritesJson, PaletteJson, RadarJson, SpriteJson, StageJson, LayerJson } from '../data/schema';

// ------------------------------------------------------------ core states

/** Engine-provided universal states (like M.U.G.E.N.'s common1). */
export const CS = {
  IDLE: 0,
  WALK_F: 1,
  WALK_B: 2,
  CROUCH: 3,
  JUMP_SQUAT: 4,
  JUMP: 5,
  LAND: 6,
  DASH: 7,
  BACKDASH: 8,
  AIRDASH: 9,
  HOVER: 10,
  BLOCK_STAND: 11,
  BLOCK_CROUCH: 12,
  BLOCK_AIR: 13,
  HIT_STAND: 14,
  HIT_CROUCH: 15,
  HIT_AIR: 16,
  GROUND_BOUNCE: 17,
  WALL_BOUNCE: 18,
  KNOCKDOWN: 19,
  WAKEUP: 20,
  THROWN: 21,
  THROW_TECH: 22,
  KO: 23,
  WIN: 24,
  WALL_CLING: 25,
  TRANSITION: 26,
} as const;
export const CORE_STATE_COUNT = 27;
/** Character move states are numbered from here (100 + index). */
export const MOVE_BASE = 100;

export const CORE_STATE_NAMES = [
  'idle', 'walkF', 'walkB', 'crouch', 'jumpSquat', 'jump', 'land', 'dash', 'backdash', 'airdash',
  'hover', 'blockStand', 'blockCrouch', 'blockAir', 'hitStand', 'hitCrouch', 'hitAir', 'groundBounce',
  'wallBounce', 'knockdown', 'wakeup', 'thrown', 'throwTech', 'ko', 'win', 'wallCling', 'transition',
];

/** Animation names looked up for each core state (with fallbacks). */
export const CORE_STATE_ANIMS: string[][] = [
  ['idle'], ['walk', 'idle'], ['walkBack', 'walk', 'idle'], ['crouch'], ['jumpSquat', 'crouch'],
  ['jump'], ['land', 'crouch'], ['dash', 'walk'], ['backdash', 'dash', 'walk'], ['airdash', 'jump'],
  ['hover', 'jump'], ['block'], ['crouchBlock', 'block'], ['airBlock', 'block'], ['hit'],
  ['hitLow', 'hit'], ['hitAir', 'hit'], ['hitAir', 'hit'], ['hitAir', 'hit'], ['knockdown'],
  ['wakeup', 'crouch'], ['hitAir', 'hit'], ['backdash', 'idle'], ['knockdown'], ['win', 'idle'],
  ['wallCling', 'jump'], ['hitAir', 'hit'],
];

export const MOVE_KIND = { normal: 0, command: 1, special: 2, super: 3, awakening: 4, throw: 5, stance: 6, parry: 7 } as const;
export const POSTURE = { stand: 0, crouch: 1, air: 2 } as const;
export const GUARD = { high: 0, low: 1, mid: 2, overhead: 3, unblockable: 4 } as const;
export const CANCEL_BIT = { normal: 1, command: 2, special: 4, super: 8, awakening: 16 } as const;

export const PHASE = { INTRO: 0, FIGHT: 1, KO: 2, ROUND_END: 3, MATCH_END: 4 } as const;

// ---------------------------------------------------------- compiled data

export interface CBox { x: number; y: number; w: number; h: number }

export interface CFrame {
  sprite: string;
  ticks: number;
  /** True when the animation frame overrides the sprite's own pivot. */
  pivotSet: boolean;
  pivotX: number;
  pivotY: number;
  offX: number;
  offY: number;
  hurt: CBox[];
  hit: CBox[];
  push: CBox;
  throwBoxes: CBox[];
  armor: boolean;
  guardPoint: boolean;
  invuln: boolean;
  hitGroup: number;
  velocity: [number, number] | null;
  spawn: number;
  sfx: string | null;
  vfx: string | null;
  /** Presentation: red range-warning boxes. */
  telegraph: CBox[];
  /** Presentation: camera zoom in permille (0 = no change) and focus (0 self, 1 target, 2 midpoint). */
  camZoom: number;
  camFocus: number;
}

export interface CAnim {
  name: string;
  loop: boolean;
  loopFrom: number;
  frames: CFrame[];
  /** Total ticks of one pass. */
  length: number;
}

export interface CHit {
  damage: number;
  chip: number;
  minDamage: number;
  hitstun: number;
  blockstun: number;
  hitstop: number;
  guard: number;
  pushback: number;
  launch: [number, number] | null;
  airLaunch: [number, number] | null;
  knockdown: number; // 0 none, 1 soft, 2 hard
  groundBounce: boolean;
  wallBounce: boolean;
  otg: boolean;
  juggleCost: number;
  meterGain: number;
  spark: string;
  sfx: string;
  shake: number;
  airUnblockable: boolean;
}

export interface CThrow {
  techWindow: number;
  damage: number;
  launch: [number, number];
  holdFrames: number;
  backThrow: boolean;
  /** Leave the victim where they were grabbed instead of pulling them in. */
  inPlace: boolean;
  /** Can grab victims in hitstun / blockstun. */
  anyState: boolean;
  /** State the thrower switches to on a grab (cinematic), or -1. */
  onGrab: number;
}

export interface CState {
  name: string;
  index: number;
  kind: number;
  posture: number;
  anim: number;
  hits: CHit[];
  cancels: number;
  cancelStates: number[];
  chain: number[];
  whiffCancel: boolean;
  jumpCancel: boolean;
  costRes: number;
  costAmount: number;
  invulnStart: number;
  invulnEnd: number;
  armorHits: number;
  physics: number; // 0 ground, 1 air, 2 keep
  friction: number;
  gravity: number; // -1 = use character gravity
  landing: number;
  next: number;
  onGuardPoint: number;
  throwDef: CThrow | null;
  afterimage: boolean;
  superFreeze: number;
  requiresAwakening: boolean;
  /** Presentation: name of a scripted cutscene drawn during this state, or null. */
  cinematic: string | null;
  /** Render-only settings for a cutscene template. */
  cineParams: Record<string, unknown> | null;
  /** First/last tick (inclusive) of the animation with hitboxes or throw boxes; -1 if none. */
  activeStart: number;
  activeEnd: number;
}

export interface CCommand {
  name: string;
  /** Relative numpad motion; negative values mean "anything but |v|". */
  motion: number[];
  charge: { dir: 'back' | 'down'; frames: number } | null;
  /** Required held direction class for normals: 0 none, 2 down, 6 forward, 4 back, 3/1 diagonals. */
  held: number;
  buttons: number;
  air: boolean;
  state: number;
  priority: number;
  requiresAwakening: boolean;
  /** Pure direction commands (dash) without buttons. */
  directional: boolean;
  /** Only reachable through a chain (target combo). */
  chainOnly: boolean;
}

export interface CProjectile {
  name: string;
  anim: number;
  vx: number;
  vy: number;
  life: number;
  durability: number;
  gravity: number;
  spawnX: number;
  spawnY: number;
  hitbox: CBox;
  hit: CHit;
  trail: boolean;
  /** Frames between re-hits on the same target (0 = once). */
  rehit: number;
  look: string | null;
}

export interface CFlight {
  mode: 'hover' | 'flight';
  fuelRes: number;
  fuelPerFrame: number;
  speed: number;
  maxFrames: number;
}

export interface CStats {
  maxHp: number;
  weight: number;
  walk: number;
  backWalk: number;
  dash: number;
  dashFrames: number;
  backdash: number;
  backdashFrames: number;
  jumpVy: number;
  jumpVx: number;
  gravity: number;
  maxFall: number;
  airJumps: number;
  airDashes: number;
  airDashSpeed: number;
  airDashFrames: number;
  wallJump: boolean;
  wallCling: boolean;
  flight: CFlight | null;
  pushWidth: number;
  attack: number;
  defense: number;
}

export interface CResource {
  id: string;
  name: string;
  kind: string;
  max: number;
  start: number;
  regen: number;
  decay: number;
  segments: number;
  color: string;
  gainOnHit: number;
  gainOnBlock: number;
  gainOnHurt: number;
}

export interface CAwakening {
  name: string;
  description: string;
  mode: string;
  triggerType: 'meter' | 'lowHp' | 'stacks';
  triggerRes: number;
  triggerAmount: number;
  duration: number;
  palette: string;
  stats: CStats;
  damage: number;
  meterGain: number;
  /** stateOverride[i] = replacement move index or -1. */
  stateOverride: number[];
  superFreeze: number;
  invuln: number;
  auraColor: string;
  /** Render-only body scale while awakened, or null. */
  bodyScale: [number, number] | null;
  /** Render-only extras while awakened (caption over the head, jawline colour). */
  look: { text: string; textColor: string; jaw: string } | null;
  /** Render-only: sprite prefix of the awakened body, or ''. */
  spritePrefix: string;
}

export interface CompiledCharacter {
  id: string;
  name: string;
  /** Announcer pronunciation (ARPAbet) or '' to guess from the name. */
  announce: string;
  title: string;
  description: string;
  groups: string[];
  lockedByDefault: boolean;
  unlockCost: number;
  /** Only obtainable as a gift: the shop refuses to sell it. */
  giftOnly: boolean;
  /** Copies its opponent when a match starts (see createMatchContext). */
  mimic: boolean;
  /** In a match: the id of the fighter this mimic is copying. */
  mimicOf?: string;
  radar: RadarJson;
  stats: CStats;
  awakening: CAwakening | null;
  resources: CResource[];
  meterRes: number;
  anims: CAnim[];
  animIndex: Record<string, number>;
  states: CState[];
  stateIndex: Record<string, number>;
  commands: CCommand[];
  projectiles: CProjectile[];
  projIndex: Record<string, number>;
  palettes: PaletteJson[];
  sprite: SpriteJson;
  coreAnims: number[];
  cpu: CharacterJson['cpu'];
  source: CharacterJson;
  /** Addon id that contributed this character, or null for core content. */
  origin: string | null;
}

export interface CHazard {
  id: string;
  name: string;
  timed: boolean;
  x: number;
  period: number;
  offset: number;
  radius: number;
  telegraph: number;
  active: number;
  box: CBox;
  hit: CHit;
  sfxWarn: string;
  sfxActive: string;
  color: string;
  /** Presentation only: atlas cells to draw (not part of the simulation). */
  sprites: HazardSpritesJson | null;
}

export interface CInteractable {
  id: string;
  name: string;
  x: number;
  y: number;
  box: CBox;
  zone: CBox;
  hp: number;
  action: 'throw' | 'vault' | 'launch';
  meterCost: number;
  hit: CHit;
  respawn: number;
  color: string;
  /** Presentation only. */
  look: string;
}

export interface CTransition {
  id: string;
  side: number; // -1 left, 1 right
  toLayout: number;
  minSpeed: number;
  damage: number;
  sequenceFrames: number;
}

export interface CLayout {
  id: string;
  name: string;
  width: number;
  halfWidth: number;
  groundY: number;
  layers: LayerJson[];
  hazards: CHazard[];
  interactables: CInteractable[];
  transitions: CTransition[];
  music: string;
}

export interface CompiledStage {
  id: string;
  name: string;
  description: string;
  initialLayout: number;
  layouts: CLayout[];
  startDistance: number;
  source: StageJson;
  origin: string | null;
}

// ------------------------------------------------------------ world state

export interface FighterState {
  slot: number;
  team: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  hp: number;
  res: number[];
  state: number;
  stateFrame: number;
  anim: number;
  animFrame: number;
  animTick: number;
  animTime: number;
  grounded: boolean;
  airJumps: number;
  airDashes: number;
  hoverFrames: number;
  hitstun: number;
  blockstun: number;
  hitstop: number;
  invuln: number;
  throwInvuln: number;
  /** Generic per-state timer (landing lag, knockdown, wake-up, tech, cling). */
  timer: number;
  juggle: number;
  comboHits: number;
  comboDamage: number;
  comboScale: number;
  groundBounced: boolean;
  wallBounced: boolean;
  /** Per-target bitmask of hit groups already connected in the current state. */
  hitMask: number[];
  /** 0 = nothing, 1 = hit, 2 = blocked, 3 = whiffed after active (current state). */
  landed: number;
  armor: number;
  awakened: number;
  awakeningUsed: boolean;
  buf: number[];
  bufHead: number;
  prevInput: number;
  chargeBack: number;
  chargeDown: number;
  chargeBackLast: number;
  chargeBackAge: number;
  chargeDownLast: number;
  chargeDownAge: number;
  throwBy: number;
  throwTimer: number;
  throwTech: number;
  throwState: number;
  counter: number;
  roundWins: number;
  /** Knockdown to apply on landing (0 none, 1 soft, 2 hard). */
  pendingKnockdown: number;
  /** Pending bounce flags from the current combo hit: 1 ground, 2 wall. */
  pendingBounce: number;
  /** Frames since this fighter was last hurt (capped). */
  hurtAge: number;
  wallTimer: number;
  maxCombo: number;
  damageDealt: number;
  lastHitBy: number;
  koFlag: boolean;
  /** Tag rules: waiting off-screen for a tag (skipped by the sim and renderer). */
  benched: boolean;
  /** Frames until this fighter may tag out again. */
  tagCooldown: number;
  /** Tag rules: HP a benched fighter can recover up to. */
  redHp: number;
}

export interface ProjectileState {
  id: number;
  owner: number;
  def: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  durability: number;
  hitMask: number;
  animTick: number;
  facing: number;
  dead: boolean;
}

export interface HazardState {
  timer: number;
  cooldown: number;
  /** 0 idle, 1 telegraph, 2 active. */
  phase: number;
  hitMask: number;
}

export interface PropState {
  hp: number;
  respawn: number;
  /** -1 idle; >=0 = flying thrown prop owned by that slot. */
  thrownBy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface StageState {
  layout: number;
  hazards: HazardState[];
  props: PropState[];
  transitionTimer: number;
  transitionVictim: number;
  transitionTarget: number;
}

export interface SimEvent {
  frame: number;
  /** sfx | vfx | shake | flash | text | awaken | ko | round */
  kind: string;
  id: string;
  entity: number;
  x: number;
  y: number;
  param: number;
}

export interface TrainingFlags {
  enabled: boolean;
  infiniteHp: boolean;
  infiniteMeter: boolean;
  /** 0 none, 1 all, 2 random, 3 after first hit */
  dummyBlock: number;
  /** 0 stand, 1 crouch, 2 jump, 3 cpu */
  dummyStance: number;
  noTimer: boolean;
}

export interface WorldState {
  frame: number;
  rng: number;
  phase: number;
  phaseTimer: number;
  roundTimer: number;
  round: number;
  roundWinner: number;
  matchWinner: number;
  superFreeze: number;
  superFreezeOwner: number;
  slowmo: number;
  fighters: FighterState[];
  projectiles: ProjectileState[];
  stage: StageState;
  nextId: number;
  training: TrainingFlags;
  events: SimEvent[];
}

export interface AdvantageMods {
  damage: number;
  meter: number;
  chip: number;
}

/**
 * versus: 1v1. ffa: everyone for themselves (3-4 fighters). teams: 2v2 all
 * on screen. tag: one fighter per team on screen, the rest tag in.
 */
export type MatchRules = 'versus' | 'ffa' | 'teams' | 'tag';

export interface MatchConfig {
  rules: MatchRules;
  /** Fighter slot -> controller (input index). Tag teams share one controller. */
  controls: number[];
  seed: number;
  roundsToWin: number;
  /** Round time in seconds; 0 = infinite. */
  roundSeconds: number;
  competitive: boolean;
  teams: number[];
  introFrames: number;
}

/** Deterministic simulation hooks (addons). Must be pure functions of their args. */
export interface SimHooks {
  modifyDamage: Array<(ctx: { attacker: FighterState; defender: FighterState; damage: number; world: WorldState }) => number>;
  onAwaken: Array<(ctx: { fighter: FighterState; world: WorldState }) => void>;
  onStageTick: Array<(ctx: { world: WorldState }) => void>;
}

export interface MatchContext {
  chars: CompiledCharacter[];
  stage: CompiledStage;
  config: MatchConfig;
  /** advantage[attacker][defender] */
  advantage: AdvantageMods[][];
  hooks: SimHooks;
}

export const EMPTY_HOOKS = (): SimHooks => ({ modifyDamage: [], onAwaken: [], onStageTick: [] });

export type { LayerJson };
