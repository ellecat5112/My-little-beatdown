/**
 * HUD colors, swappable for accessibility. Gameplay-critical information
 * (health, recoverable health, teams, advantage, warnings) never relies on
 * red-vs-green or blue-vs-yellow alone in the matching color mode, and the
 * high-contrast variant adds bright outlines and solid backgrounds.
 * Presentation only.
 */
export type ColorMode = 'default' | 'redGreen' | 'blueYellow';

export interface HudTheme {
  /** Health fill, health under 30%, recently lost health (trail), empty bar. */
  hp: string;
  hpLow: string;
  hpLost: string;
  hpBack: string;
  /** Recoverable (tag bench) health and bench health. */
  hpRed: string;
  benchHp: string;
  /** Bar outlines and panel fill behind text. */
  outline: string;
  panel: string;
  text: string;
  dim: string;
  /** Positive / negative / warning accents. */
  good: string;
  bad: string;
  warn: string;
  /** Round pips and highlights. */
  gold: string;
  teams: readonly string[];
  /** Outline thickness in pixels (high contrast = 2). */
  border: number;
}

const DEFAULT: HudTheme = {
  hp: '#ffd040',
  hpLow: '#ff8a20',
  hpLost: '#ff3040',
  hpBack: '#3a1020',
  hpRed: '#c03050',
  benchHp: '#9ad0ff',
  outline: '#000000',
  panel: 'rgba(0,0,0,0.45)',
  text: '#ffffff',
  dim: '#8a80a0',
  good: '#7ee06a',
  bad: '#ff5050',
  warn: '#ff5050',
  gold: '#ffe066',
  teams: ['#ff8ac0', '#8ad0ff', '#a0f070', '#ffd060'],
  border: 1,
};

/** Protanopia / deuteranopia: blue vs orange instead of green vs red (Okabe-Ito colors). */
const RED_GREEN: Partial<HudTheme> = {
  hp: '#56b4e9',
  hpLow: '#e69f00',
  hpLost: '#f0e442',
  hpBack: '#1a2440',
  hpRed: '#e69f00',
  benchHp: '#56b4e9',
  good: '#56b4e9',
  bad: '#e69f00',
  warn: '#e69f00',
  teams: ['#e69f00', '#56b4e9', '#f0e442', '#cc79a7'],
};

/** Tritanopia: red vs teal instead of blue vs yellow. */
const BLUE_YELLOW: Partial<HudTheme> = {
  hp: '#40d8c8',
  hpLow: '#ff4a6a',
  hpLost: '#ffffff',
  hpBack: '#301018',
  hpRed: '#ff4a6a',
  benchHp: '#40d8c8',
  good: '#40d8c8',
  bad: '#ff4a6a',
  warn: '#ff4a6a',
  gold: '#ff9ab0',
  teams: ['#ff4a6a', '#40d8c8', '#ffffff', '#c080ff'],
};

const HIGH_CONTRAST: Partial<HudTheme> = {
  outline: '#ffffff',
  panel: 'rgba(0,0,0,0.85)',
  hpBack: '#000000',
  dim: '#c8c8c8',
  border: 2,
};

export function hudTheme(mode: ColorMode = 'default', highContrast = false): HudTheme {
  const base = { ...DEFAULT, ...(mode === 'redGreen' ? RED_GREEN : mode === 'blueYellow' ? BLUE_YELLOW : {}) };
  return highContrast ? { ...base, ...HIGH_CONTRAST } : base;
}

export const DEFAULT_HUD_THEME = DEFAULT;
