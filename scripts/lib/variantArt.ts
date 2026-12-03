/**
 * Unique sprites for the variant ponies. Each variant starts from its base
 * pony's frames (still in the base pony's colours, so the variant's palettes
 * keep recolouring it) and gets hand-placed pixel art on top: hats, capes,
 * goggles, eyes, bags, hair pieces and a new cutie mark. Accessory colours
 * are fixed: no palette remaps them.
 *
 * Art grids: one string per row, '.' is transparent, every other character
 * is looked up in the legend. Positions are in the base pony's STAND frame
 * (64x64 cell coordinates); walk / fly frames are matched automatically
 * (head and body are tracked separately), so the art follows the pony.
 */
import { blankPix, hexToRgba32, type Pix } from '../../src/engine/render/spriteForge';

export interface Stamp {
  /** Top-left in stand-frame coordinates (y may be negative: frames get headroom). */
  at: [number, number];
  rows: string[];
  legend: Record<string, string>;
  /** Which part of the pony it rides on. */
  on: 'head' | 'body';
}

export interface VariantDef {
  /** New sprite prefix (cells "<id>.stand", ...). */
  id: string;
  /** Base pony's prefix (without the dot). */
  base: string;
  /** Base frames to rebuild (fly frames for pegasi). */
  frames: string[];
  /** Rectangle [x0, y0, x1, y1] (stand frame) whose cutie-mark pixels are painted over with the coat. */
  clearMark?: [number, number, number, number];
  stamps: Stamp[];
  /** New emblem: the base pony's emblem tile with this mark drawn 3x. */
  emblem?: Stamp;
}

const TRIXIE_HAT: Stamp = {
  on: 'head',
  at: [33, -7],
  legend: { O: '#241a5c', D: '#3b2d96', M: '#5a48c8', L: '#7f6ef0', S: '#ffe680' },
  rows: [
    '....OO................',
    '...OMMO...............',
    '...OMMMO..............',
    '....OMMMO.............',
    '....OMMLMO............',
    '.....OMMSMO...........',
    '.....OMMMMLO..........',
    '.....OMMMMMMO.........',
    '....OMMSMMMLMO........',
    '....OMMMMMMMMMO.......',
    '...OMMMMMMSMMMLO......',
    '...OMMMMMMMMMMMMO.....',
    '..ODDDDDDDDDDDDDDO....',
    'OOMMMMMMSMMMMMMMMMOO..',
    'ODLLLLLLLLLLLLLLLLLLDO',
    '.OOOOOOOOOOOOOOOOOOOO.',
  ],
};

const TRIXIE_CAPE: Stamp = {
  on: 'body',
  at: [29, 24],
  legend: { O: '#241a5c', c: '#3b2d96', C: '#5a48c8', S: '#ffe680', G: '#ffd040' },
  rows: [
    '..........OOOO.',
    '.......OOOCCCGO',
    '....OOOCCCCCCGO',
    '..OOCCCCSCCCCO.',
    '.OCCCCCCCCCcO..',
    'OcCCCSCCCcCO...',
    'OccCcCcCcOO....',
    '.OOcOcOcO......',
  ],
};

const STAR_MARK = (at: [number, number]): Stamp => ({
  on: 'body',
  at,
  legend: { O: '#a050c0', S: '#ffe0ff', T: '#40c8d8' },
  rows: [
    '....O...',
    '...OSO..',
    '.OOSSSOO',
    '..OSSSO.',
    '.TOSOSO.',
    'TT.O.O..',
    'T.......',
  ],
});

const BOLTS_MARK = (at: [number, number]): Stamp => ({
  on: 'body',
  at,
  legend: { O: '#a05000', Y: '#ffd020' },
  rows: [
    '..O...O.',
    '.OY..OY.',
    'OYY.OYY.',
    '.YYO.YYO',
    '.OYO.OYO',
    '..YO..Y.',
    '..O...O.',
  ],
});

const BUBBLES_MARK = (at: [number, number]): Stamp => ({
  on: 'body',
  at,
  legend: { O: '#5a8ac0', b: '#c8e8ff', W: '#ffffff' },
  rows: [
    '.OO.....',
    'OWbO.OO.',
    'ObbOOWbO',
    '.OO.ObbO',
    '.....OO.',
    '.OO.....',
    'OWbO....',
    '.OO.....',
  ],
});

const PINK_STAR_MARK = (at: [number, number]): Stamp => ({
  on: 'body',
  at,
  legend: { O: '#a02070', P: '#ff70c0', W: '#ffd0ee' },
  rows: [
    '...O...',
    '..OPO..',
    'OOPWPOO',
    '.OPPPO.',
    '.OPOPO.',
    '.O...O.',
  ],
});

const HEART_MARK = (at: [number, number]): Stamp => ({
  on: 'body',
  at,
  legend: { O: '#602080', H: '#c060ff', W: '#ffffff' },
  rows: [
    '.OO.OO.',
    'OHWOHHO',
    'OHHHHHO',
    '.OHHHO.',
    '..OHO..',
    '...O...',
  ],
});

export const VARIANTS: VariantDef[] = [
  {
    id: 'trixie',
    base: 'moonoc',
    frames: ['stand', 'walk1', 'walk2'],
    stamps: [TRIXIE_CAPE, TRIXIE_HAT],
  },
  {
    id: 'starlight',
    base: 'twilight',
    frames: ['stand', 'walk1', 'walk2'],
    clearMark: [16, 26, 28, 36],
    stamps: [STAR_MARK([19, 28])],
    emblem: STAR_MARK([0, 0]),
  },
  {
    id: 'lightningdust',
    base: 'dash',
    frames: ['stand', 'walk1', 'walk2', 'fly0', 'fly1', 'fly2', 'fly3', 'fly4'],
    clearMark: [24, 28, 32, 36],
    stamps: [
      {
        on: 'head',
        at: [36, 6],
        legend: { O: '#3a2a1a', Y: '#ffb020', y: '#e07a10', W: '#fff4c0', s: '#5a3a20' },
        rows: [
          '..........OOOOO.',
          '.........OYYWYYO',
          'sssssssssOYyYYYO',
          'sssssssssOYYYyYO',
          '.........OyYYYyO',
          '..........OOOOO.',
        ],
      },
      BOLTS_MARK([24, 29]),
    ],
    emblem: BOLTS_MARK([0, 0]),
  },
  {
    id: 'derpy',
    base: 'goldoc',
    frames: ['stand', 'walk1', 'walk2'],
    clearMark: [24, 27, 36, 37],
    stamps: [
      // Wonky eye: the iris drifts up and back.
      {
        on: 'head',
        at: [44, 15],
        legend: { K: '#000000', W: '#ffffff', B: '#e0b020', P: '#4a3000' },
        rows: [
          'KBBWWK',
          'KBPWWK',
          'KBBWWK',
          'KWWWWK',
          'KWWWWK',
          'KWWWWK',
          'KWWWWK',
        ],
      },
      BUBBLES_MARK([23, 28]),
      // Mail bag with a strap over the shoulder.
      {
        on: 'body',
        at: [31, 24],
        legend: { O: '#4a2a10', M: '#8a5a2a', L: '#b07a40', G: '#e0c040' },
        rows: [
          '........OO',
          '.......OMO',
          '......OMO.',
          '.....OMO..',
          'OOOOOOOO..',
          'OLLLLLLO..',
          'OMMMGMMO..',
          'OMMMMMMO..',
          'OMMMMMMO..',
          '.OOOOOO...',
        ],
      },
    ],
    emblem: BUBBLES_MARK([0, 0]),
  },
  {
    id: 'pipp',
    base: 'fluttershy',
    frames: ['stand', 'walk1', 'walk2', 'fly'],
    clearMark: [22, 28, 31, 35],
    stamps: [
      {
        on: 'head',
        at: [38, 1],
        legend: { O: '#8a5a00', G: '#ffd040', g: '#e0a020', P: '#ff60c0', W: '#fff0a0' },
        rows: [
          '....O...O....',
          '...OGO.OPO...',
          '..OGWGOGPGO..',
          '.OGGGGGGGGGO.',
          '.OgggggggggO.',
          '..OOOOOOOOO..',
        ],
      },
      PINK_STAR_MARK([24, 29]),
    ],
    emblem: PINK_STAR_MARK([0, 0]),
  },
  {
    id: 'izzy',
    base: 'rarity',
    frames: ['stand', 'walk1', 'walk2'],
    clearMark: [23, 29, 32, 37],
    stamps: [
      {
        on: 'head',
        at: [50, 9],
        legend: { O: '#a04080', P: '#ff8ad0', Y: '#ffe060' },
        rows: ['.OPO.', 'OPPPO', 'PPYPP', 'OPPPO', '.OPO.'],
      },
      HEART_MARK([24, 30]),
    ],
    emblem: HEART_MARK([0, 0]),
  },
];

/** Extra rows of headroom above a variant frame (hats). */
export const HEADROOM = 10;

// --------------------------------------------------------------- generator

const opaque = (c: number) => c >>> 24 >= 16;

/** Translation (dx, dy) that best maps `a`'s pixels in rows [y0, y1) onto `b`. */
function matchOffset(a: Pix, b: Pix, y0: number, y1: number, x0 = 0, x1 = a.w): [number, number] {
  let best: [number, number] = [0, 0];
  let bestScore = -1;
  for (let dy = -8; dy <= 8; dy++) {
    for (let dx = -8; dx <= 8; dx++) {
      let score = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const c = a.data[y * a.w + x]!;
          if (!opaque(c)) continue;
          const X = x + dx;
          const Y = y + dy;
          if (X >= 0 && Y >= 0 && X < b.w && Y < b.h && b.data[Y * b.w + X] === c) score++;
        }
      }
      // Prefer no movement on ties.
      if (score > bestScore || (score === bestScore && Math.abs(dx) + Math.abs(dy) < Math.abs(best[0]) + Math.abs(best[1]))) {
        bestScore = score;
        best = [dx, dy];
      }
    }
  }
  return best;
}

function stampOnto(p: Pix, s: Stamp, ox: number, oy: number, scale = 1): void {
  s.rows.forEach((row, r) => {
    [...row].forEach((ch, c) => {
      if (ch === '.') return;
      const hex = s.legend[ch];
      if (!hex) throw new Error(`stamp: no colour for '${ch}'`);
      for (let a = 0; a < scale; a++) {
        for (let b = 0; b < scale; b++) {
          const x = ox + c * scale + b;
          const y = oy + r * scale + a;
          if (x >= 0 && y >= 0 && x < p.w && y < p.h) p.data[y * p.w + x] = hexToRgba32(hex);
        }
      }
    });
  });
}

/** Paint the old cutie mark over with the surrounding coat colour. */
function clearMark(p: Pix, rect: [number, number, number, number], dx: number, dy: number, top: number): void {
  const [x0, y0, x1, y1] = [rect[0] + dx, rect[1] + dy + top, rect[2] + dx, rect[3] + dy + top];
  // Colours common on the body outside the rect are coat / shading / outline: keep those.
  const counts = new Map<number, number>();
  for (let y = y0 - 4; y <= y1 + 4; y++) {
    for (let x = x0 - 8; x <= x1 + 8; x++) {
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
      const c = p.data[y * p.w + x];
      if (c !== undefined && opaque(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
  }
  const coat = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (coat === undefined) return;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const c = p.data[y * p.w + x]!;
      if (opaque(c) && (counts.get(c) ?? 0) < 6) p.data[y * p.w + x] = coat;
    }
  }
}

/** Build one variant frame from the base pony's stand frame and the frame being converted. */
export function variantFrame(def: VariantDef, stand: Pix, frame: Pix): Pix {
  const out = blankPix(frame.w, frame.h + HEADROOM, frame.px, frame.py + HEADROOM);
  out.data.set(frame.data, HEADROOM * frame.w);
  const headRows = stand.py - 26;
  const head = matchOffset(stand, frame, 0, headRows);
  const body = matchOffset(stand, frame, headRows, stand.py - 13, 8, stand.w - 8);
  if (def.clearMark) clearMark(out, def.clearMark, body[0], body[1], HEADROOM);
  for (const s of def.stamps) {
    const [dx, dy] = s.on === 'head' ? head : body;
    stampOnto(out, s, s.at[0] + dx, s.at[1] + dy + HEADROOM);
  }
  return out;
}

/** The base pony's emblem tile with the variant's mark drawn large in the middle. */
export function variantEmblem(tile: Pix, mark: Stamp): Pix {
  const out = { ...tile, data: tile.data.slice() };
  // Background = the tile's most common colour; the frame = the thinnest run
  // of other colours before it on any row. Everything inside the frame is repainted.
  const counts = new Map<number, number>();
  for (const c of tile.data) if (c >>> 24) counts.set(c, (counts.get(c) ?? 0) + 1);
  const bg = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  let b = tile.w >> 2;
  for (let y = 0; y < tile.h; y++) {
    let x = 0;
    while (x < b && tile.data[y * tile.w + x] !== bg) x++;
    b = Math.min(b, x);
  }
  b = Math.max(1, b);
  for (let y = b; y < tile.h - b; y++) for (let x = b; x < tile.w - b; x++) out.data[y * tile.w + x] = bg;
  const w = Math.max(...mark.rows.map((r) => r.length));
  const h = mark.rows.length;
  const scale = Math.max(1, Math.min(Math.floor((tile.w - 2 * b - 4) / w), Math.floor((tile.h - 2 * b - 4) / h)));
  stampOnto(out, mark, Math.floor((tile.w - w * scale) / 2), Math.floor((tile.h - h * scale) / 2), scale);
  return out;
}
