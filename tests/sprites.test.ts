import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { decodePng, encodePng } from '../scripts/lib/png';
import { ContentRegistry, loadCoreContent } from '../src/engine/data/registry';
import { SheetSprites, missingSprites, ponyFx } from '../src/engine/render/sheetSprites';
import { blankPix, colorMap, cutCell, forge, hexToRgba32, opaqueBounds, recolor, type SheetPixels } from '../src/engine/render/spriteForge';

const PUBLIC = join(__dirname, '..', 'public');

function sheet(): SheetPixels {
  const img = decodePng(readFileSync(join(PUBLIC, 'assets/sprites/equestria_sheet.png')));
  return { w: img.width, h: img.height, data: new Uint32Array(img.data.buffer, img.data.byteOffset, img.width * img.height) };
}

async function registry(): Promise<ContentRegistry> {
  const r = new ContentRegistry();
  await loadCoreContent(r, async (u) => JSON.parse(readFileSync(join(PUBLIC, u), 'utf8')), 'assets/');
  return r;
}

describe('png codec', () => {
  it('round-trips RGBA pixels', () => {
    const data = new Uint8Array(3 * 2 * 4).map((_, i) => (i * 37) & 255);
    const back = decodePng(encodePng({ width: 3, height: 2, data }));
    expect(back.width).toBe(3);
    expect([...back.data]).toEqual([...data]);
  });
});

describe('sprite forge', () => {
  const sh = sheet();

  it('cuts cells with explicit and automatic pivots', () => {
    const stand = cutCell(sh, { rect: [0, 128, 64, 64], pivot: [28, 52] });
    expect([stand.px, stand.py]).toEqual([28, 52]);
    const magic = cutCell(sh, { rect: [215, 145, 14, 13], pivot: 'center' });
    expect(opaqueBounds(magic)).not.toBeNull();
    expect([magic.px, magic.py]).toEqual([7, 6]);
  });

  it('removes leg rows so the body sinks but the hooves stay on the ground', () => {
    const stand = cutCell(sh, { rect: [0, 128, 64, 64], pivot: [28, 52] });
    const crouch = forge(stand, [{ op: 'legs', rows: 8 }], { anchors: { legLine: -12 }, resolve: () => null });
    const sb = opaqueBounds(stand)!;
    const cb = opaqueBounds(crouch)!;
    expect(sb[3] - sb[1] - (cb[3] - cb[1])).toBe(8);
    // Pivot is still on the bottom row.
    expect(crouch.py).toBe(cb[3]);
  });

  it('scales, rotates and flips around anchors without losing pixels', () => {
    const magic = cutCell(sh, { rect: [215, 145, 14, 13], pivot: 'center' });
    const big = forge(magic, [{ op: 'scale', x: 2, y: 2, about: 'center' }], { anchors: {}, resolve: () => null });
    expect(big.w).toBeGreaterThanOrEqual(26);
    expect(opaqueBounds(big)).not.toBeNull();
    const stand = cutCell(sh, { rect: [0, 128, 64, 64], pivot: [28, 52] });
    const rear = forge(stand, [{ op: 'rotate', deg: -30, about: 'rear' }], { anchors: { rear: -6 }, resolve: () => null });
    expect(rear.h).toBeGreaterThan(stand.h - 14);
    const flipped = forge(stand, [{ op: 'flipX' }], { anchors: {}, resolve: () => null });
    expect(flipped.w).toBe(opaqueBounds(stand)![2] - opaqueBounds(stand)![0] + 1);
  });

  it('recolours with exact colour maps', () => {
    const p = blankPix(2, 1, 0, 0);
    p.data[0] = hexToRgba32('#c0a6c6');
    p.data[1] = hexToRgba32('#ffffff');
    const out = recolor(p, colorMap({ '#c0a6c6': '#112233' }));
    expect(out.data[0]).toBe(hexToRgba32('#112233'));
    expect(out.data[1]).toBe(hexToRgba32('#ffffff'));
  });

  it('draws the built-in pony effects', () => {
    for (const n of ['fx.apple', 'fx.bolt0', 'fx.star1', 'fx.heart', 'fx.balloon1', 'fx.rainbow0', 'fx.cloud', 'fx.confetti0', 'fx.cake']) {
      expect(opaqueBounds(ponyFx(n)!), n).not.toBeNull();
    }
    expect(ponyFx('fx.nope')).toBeNull();
  });
});

describe('sheet characters', () => {
  it('every pose of every sheet character resolves to pixels', async () => {
    const reg = await registry();
    expect(reg.issues.filter((i) => i.severity === 'error')).toEqual([]);
    const sh = sheet();
    const sprites = new SheetSprites((id) => {
      const json = reg.atlases.get(id);
      return json ? { json, pixels: sh } : undefined;
    });
    let checked = 0;
    for (const c of reg.characters.values()) {
      if (c.sprite.type !== 'sheet') continue;
      expect(missingSprites(c, reg.atlases.get(c.sprite.atlas)!)).toEqual([]);
      for (const a of c.anims) {
        for (const f of a.frames) {
          const p = sprites.pix(c, f.sprite);
          expect(p, `${c.id}: ${f.sprite}`).not.toBeNull();
          expect(opaqueBounds(p!), `${c.id}: ${f.sprite} is empty`).not.toBeNull();
          checked++;
        }
      }
      expect(sprites.icon(c)!.w).toBe(32);
    }
    expect(checked).toBeGreaterThan(50);
  });
});
