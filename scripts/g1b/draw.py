#!/usr/bin/env python3
"""
G1 Pack 2 sprite baker: draws the non-pony characters in code and packs them
into public/addons-sample/g1b-pack/sprites (atlas "g1bpack").

    python3 scripts/g1b/draw.py

Each creature is a drawing function of a pose (walk phase, reach, cast,
crouch, air...). A few generic transforms (hurt, knocked down, lean, guard)
are rotations of that drawing. Every creature gets:
  <id>.stand / walk1 / walk2            base frames (derived poses work off them)
  <id>.pose.<frame>                     baked poses that replace derived frames
  <id>.awake.*                          the awakened body, for those that change shape
  <id>.mark, <id>.<extra>               emblem tile and projectile / helper sprites
"""
import json
import math
import os
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = os.path.join(ROOT, 'public', 'addons-sample', 'g1b-pack', 'sprites')
PREFIX = 'g1b_'

CW, CH = 220, 230          # drawing canvas
PX, PY = 110, 210          # pivot (feet) on the canvas


def rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (255,)


def shade(h, k):
    r, g, b, _ = rgb(h)
    if k < 1:
        return '#%02x%02x%02x' % (int(r * k), int(g * k), int(b * k))
    return '#%02x%02x%02x' % tuple(min(255, int(v + (255 - v) * (k - 1))) for v in (r, g, b))


class Pose:
    def __init__(self, walk=0.0, reach=0.0, cast=0.0, crouch=0.0, air=0.0, low=False, open_=0.0):
        self.walk, self.reach, self.cast, self.crouch, self.air, self.low, self.open = walk, reach, cast, crouch, air, low, open_


class D:
    """Drawing helper in pivot-relative coordinates (x right = forward, y up = negative)."""

    def __init__(self):
        self.im = Image.new('RGBA', (CW, CH), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im)

    def P(self, x, y):
        return (PX + round(x), PY + round(y))

    def ell(self, cx, cy, rx, ry, col):
        if rx < 0.5 or ry < 0.5:
            return
        self.d.ellipse([PX + round(cx - rx), PY + round(cy - ry), PX + round(cx + rx), PY + round(cy + ry)], fill=rgb(col))

    def poly(self, pts, col):
        self.d.polygon([self.P(x, y) for x, y in pts], fill=rgb(col))

    def line(self, x0, y0, x1, y1, w, col):
        self.d.line([self.P(x0, y0), self.P(x1, y1)], fill=rgb(col), width=max(1, round(w)))
        r = w / 2
        if w >= 3:
            self.ell(x0, y0, r - 0.5, r - 0.5, col)
            self.ell(x1, y1, r - 0.5, r - 0.5, col)

    def rect(self, x, y, w, h, col):
        self.d.rectangle([PX + round(x), PY + round(y), PX + round(x + w) - 1, PY + round(y + h) - 1], fill=rgb(col))

    def px(self, x, y, col):
        self.d.point(self.P(x, y), fill=rgb(col))

    def limb(self, x0, y0, ang, length, w, col, bend=0.0):
        """A two-part limb from (x0,y0) at angle (deg, 0 = forward, 90 = down). Returns the tip."""
        a = math.radians(ang)
        mx, my = x0 + math.cos(a) * length / 2, y0 + math.sin(a) * length / 2
        b = math.radians(ang + bend)
        tx, ty = mx + math.cos(b) * length / 2, my + math.sin(b) * length / 2
        self.line(x0, y0, mx, my, w, col)
        self.line(mx, my, tx, ty, max(1, w - 1), col)
        return tx, ty


def outline(im):
    """Selective outline: each edge pixel takes a darker copy of its neighbour."""
    src = im.load()
    out = im.copy()
    o = out.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            if src[x, y][3]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                X, Y = x + dx, y + dy
                if 0 <= X < w and 0 <= Y < h and src[X, Y][3] > 128:
                    r, g, b, _ = src[X, Y]
                    o[x, y] = (int(r * 0.32), int(g * 0.3), int(b * 0.36), 255)
                    break
    return out


def finish(im, rot=0.0, drop=0):
    if rot:
        im = im.rotate(rot, resample=Image.NEAREST, center=(PX, PY))
    if drop:
        im = im.transform(im.size, Image.AFFINE, (1, 0, 0, 0, 1, -drop), resample=Image.NEAREST)
    im = outline(im)
    bb = im.getbbox() or (PX, PY, PX + 1, PY + 1)
    crop = im.crop(bb)
    return crop, (PX - bb[0], PY - bb[1])


# =================================================================== creatures
# Each returns nothing; draws onto d for pose p. `form` = 'awake' for the awakened body.

def lavan(d, p, form):
    rock, crack, core, eye = '#4a3030', '#ff7a10', '#ffd040', '#fff6a0'
    s = p.walk
    cr = p.crouch * 8
    # legs
    d.limb(-8, -26 + cr, 100 + s * 18, 26 - cr, 9, rock)
    d.limb(8, -26 + cr, 80 - s * 18, 26 - cr, 9, shade(rock, 1.15))
    # body: hulking torso
    d.ell(0, -44 + cr, 20, 22, rock)
    d.ell(4, -48 + cr, 14, 14, shade(rock, 1.2))
    for x0, y0, x1, y1 in ((-10, -56, -2, -40), (-2, -40, 6, -46), (6, -46, 12, -30), (-14, -38, -6, -28)):
        d.line(x0, y0 + cr, x1, y1 + cr, 2, crack)
    d.ell(2, -46 + cr, 5, 5, core)
    # head with a crown of flame
    hy = -70 + cr
    d.ell(6, hy, 11, 10, rock)
    for i, (fx, fh) in enumerate(((-4, 12), (1, 16), (6, 19), (11, 14), (15, 9))):
        d.poly([(fx - 4, hy - 4), (fx + 4, hy - 4), (fx + (2 if i % 2 else -1), hy - 4 - fh)], crack)
        d.poly([(fx - 2, hy - 4), (fx + 2, hy - 4), (fx, hy - 4 - fh * 0.6)], core)
    d.rect(8, hy - 2, 4, 2, eye)
    d.rect(13, hy - 2, 3, 2, eye)
    d.line(6, hy + 5, 15, hy + 4, 2, crack)
    # arms
    ra = -60 * p.cast + (1 - p.cast) * (60 - 75 * p.reach)
    if p.low:
        ra = 35
    d.limb(-14, -54 + cr, 110 - 90 * p.cast, 26, 8, rock, bend=-20)
    tx, ty = d.limb(14, -54 + cr, ra, 28 + 8 * p.reach, 9, shade(rock, 1.15), bend=-15 + 15 * p.reach)
    d.ell(tx, ty, 5, 5, crack)
    d.ell(tx, ty, 3, 3, core)


def mimic(d, p, form):
    wood, dark, gold, tongue, teeth = '#9a5a2a', '#5a3010', '#ffc030', '#e03050', '#fffaf0'
    s = p.walk
    hop = abs(s) * 4 + p.air * 6
    gape = 6 + 18 * max(p.reach, p.cast, p.open)
    cr = p.crouch * 6
    # stubby legs
    d.limb(-10, -8 - hop, 95 + s * 25, 9, 4, dark)
    d.limb(10, -8 - hop, 85 - s * 25, 9, 4, dark)
    by = -10 - hop + cr
    # box
    d.rect(-18, by - 18, 36, 18, wood)
    d.rect(-18, by - 18, 36, 3, gold)
    d.rect(-2, by - 15, 4, 6, gold)
    for x in (-18, 15):
        d.rect(x, by - 18, 3, 18, gold)
    # mouth interior
    d.poly([(-16, by - 18), (16, by - 18), (14, by - 18 - gape), (-16, by - 20 - gape * 0.6)], '#401020')
    d.ell(4, by - 20 - gape * 0.3, 9, 3 + gape * 0.15, tongue)
    for i in range(6):
        x = -14 + i * 5.5
        d.poly([(x, by - 18), (x + 4, by - 18), (x + 2, by - 23)], teeth)
    # lid, tilted open toward the back
    a = math.radians(-8 - gape * 2.2)
    lx, ly = -18, by - 18
    pts = [(lx, ly), (lx + 36 * math.cos(a), ly + 36 * math.sin(a))]
    nx, ny = math.sin(a) * 10, -math.cos(a) * 10
    lid = [pts[0], pts[1], (pts[1][0] + nx, pts[1][1] + ny), (pts[0][0] + nx, pts[0][1] + ny)]
    d.poly(lid, wood)
    d.line(pts[0][0] + nx, pts[0][1] + ny, pts[1][0] + nx, pts[1][1] + ny, 2, gold)
    for i in range(6):
        t = 0.08 + i * 0.16
        x, y = pts[0][0] + (pts[1][0] - pts[0][0]) * t, pts[0][1] + (pts[1][1] - pts[0][1]) * t
        d.poly([(x - 2, y), (x + 2, y), (x - nx * 0.4, y - ny * 0.4)], teeth)
    # eyes peeking from under the lid
    ex, ey = pts[0][0] + (pts[1][0] - pts[0][0]) * 0.6, pts[0][1] + (pts[1][1] - pts[0][1]) * 0.6
    d.ell(ex, ey + 4, 3, 3, '#ffe040')
    d.px(ex + 1, ey + 4, '#000000')
    d.ell(ex - 8, ey + 5, 2, 2, '#ffe040')


def ruff(d, p, form):
    body, white, beak, talon, wing = '#7a4a20', '#ffffff', '#ffc020', '#ffb020', '#5a3410'
    s = p.walk
    fly = p.air > 0 or p.reach > 0.5
    cr = p.crouch * 6
    # legs
    if not fly:
        d.limb(-3, -14 + cr, 95 + s * 20, 14 - cr, 3, talon)
        d.limb(4, -14 + cr, 85 - s * 20, 14 - cr, 3, talon)
    else:
        d.line(0, -18, -6, -10, 3, talon)
        d.line(3, -18, 10 + 8 * p.reach, -12, 3, talon)
    by = -26 + cr
    tilt = 10 * p.reach
    d.ell(0, by, 12, 13, body)
    d.ell(3, by + 2, 7, 9, shade(body, 1.25))
    # tail feathers
    d.poly([(-10, by + 4), (-22, by + 10 + tilt / 2), (-20, by + 2), (-24, by - 2), (-10, by - 4)], wing)
    # head
    hx, hy = 8 + 6 * p.reach, by - 16 + tilt
    d.ell(hx, hy, 8, 8, white)
    d.ell(hx - 2, hy + 6, 7, 4, white)
    d.poly([(hx + 6, hy - 2), (hx + 15 + 6 * p.reach, hy + 1), (hx + 6, hy + 4)], beak)
    d.px(hx + 13 + 6 * p.reach, hy + 2, shade(beak, 0.5))
    d.rect(hx + 2, hy - 3, 2, 2, '#202020')
    d.line(hx, hy - 5, hx + 5, hy - 4, 1, '#a07040')
    # wings
    if fly or p.cast > 0:
        up = 1 if (p.walk >= 0 or p.cast > 0) else -1
        for side, k in ((-1, 1.0), (1, 0.8)):
            d.poly([(-2, by - 6), (-6 - 18 * k, by - 22 * up - 6), (-26 * k, by - 14 * up), (-10, by + 2)], shade(wing, 0.9 + 0.2 * k))
            for f in range(4):
                d.line(-8 - f * 5 * k, by - 4 - f * 3 * up, -10 - f * 5 * k - 4, by - 10 * up - f * 4 * up, 2, shade(wing, 1.2))
    else:
        d.poly([(-6, by - 8), (8, by - 6), (6, by + 8), (-12, by + 8)], wing)
        d.line(-8, by + 2, 4, by - 2, 1, shade(wing, 1.3))


def mountain(d, p, form):
    rock, rock2, snow, crown, gem = '#7a7a86', '#5e5e6a', '#ffffff', '#ffd030', '#e02050'
    legs = form == 'awake'
    base = 0
    if legs:
        # 1980s pin-up legs: long, crossed at the knee in stand, high heels and stockings
        s = p.walk
        skin, heel, sock = '#ffd0b0', '#e01030', '#202028'
        lift = 46 - p.crouch * 10
        for side, ang in ((-1, 96 + s * 14), (1, 84 - s * 14)):
            x0 = side * 12
            kx, ky = x0 + math.cos(math.radians(ang)) * 22, -lift + math.sin(math.radians(ang)) * 22
            fx = kx + (side * -3 if not s else math.cos(math.radians(ang + 6)) * 2)
            d.line(x0, -lift, kx, ky, 7, skin)
            d.line(kx, ky, fx, -4, 5, skin)
            d.line(kx - 1, ky + 3, fx, -5, 4, sock)
            d.poly([(fx - 2, -6), (fx + 7, -2), (fx + 7, 0), (fx - 3, 0)], heel)
            d.line(fx - 2, -4, fx - 3, 0, 2, heel)
            d.rect(x0 - 4, -lift - 2, 8, 3, '#ff60a0')
        base = -lift
    sh = p.cast * 3 + p.reach * 2
    # the mountain
    d.poly([(-46, base), (-26, base - 40), (-6, base - 70 - sh), (14, base - 52), (28, base - 62), (46, base)], rock)
    d.poly([(-46, base), (-26, base - 40), (-20, base - 30), (-30, base)], rock2)
    d.poly([(14, base - 52), (28, base - 62), (46, base), (30, base)], rock2)
    d.poly([(-15, base - 55), (-6, base - 70 - sh), (5, base - 58), (0, base - 54), (-6, base - 60), (-10, base - 52)], snow)
    d.poly([(22, base - 55), (28, base - 62), (33, base - 50), (28, base - 52)], snow)
    # crown
    cy = base - 70 - sh
    d.poly([(-14, cy + 2), (-14, cy - 8), (-10, cy - 3), (-6, cy - 12), (-2, cy - 3), (2, cy - 8), (2, cy + 2)], crown)
    d.ell(-6, cy - 1, 2, 2, gem)
    # regal face
    fy = base - 36
    d.ell(-6, fy, 5, 4, '#ffffff')
    d.ell(12, fy, 5, 4, '#ffffff')
    d.ell(-4, fy + 1, 2, 2, '#202030')
    d.ell(14, fy + 1, 2, 2, '#202030')
    d.line(-12, fy - 6, -1, fy - 5, 2, rock2)
    d.line(7, fy - 5, 18, fy - 6, 2, rock2)
    mo = 2 + 6 * max(p.reach, p.cast)
    d.ell(4, fy + 12, 8, mo, '#301820')
    d.poly([(-6, fy + 7), (4, fy + 5), (14, fy + 7), (4, fy + 9)], '#d0d0d8')  # stone moustache
    # pebbly arms of rubble when attacking
    if p.reach > 0 or p.cast > 0:
        a = -50 if p.cast else 10 - 40 * p.reach
        tx, ty = d.limb(30, base - 26, a, 26, 8, rock2, bend=-10)
        d.ell(tx, ty, 6, 6, rock)


def grogar(d, p, form):
    god = form == 'awake'
    fur = '#4a68b0' if not god else '#5a0a1a'
    fur2 = shade(fur, 1.25)
    horn = '#d0a060' if not god else '#ffd0a0'
    eye = '#ff2020' if not god else '#ffffff'
    s = p.walk
    cr = p.crouch * 6
    by = -26 + cr - (8 if god else 0)
    if god:
        # an ethereal body trailing into crimson smoke instead of legs
        for i in range(6):
            d.ell(-10 - i * 4, by + 8 + i * 3, 8 - i, 6 - i * 0.6, shade('#a01030', 1 + i * 0.08))
        for i, r in enumerate((26, 22)):
            d.d.ellipse([PX + 4 - r, PY + by - 30 - r // 2, PX + 4 + r, PY + by - 30 + r // 2], outline=rgb('#ff4060' if i == 0 else '#ffd0a0'))
    else:
        for x, ph in ((-12, s), (-6, -s), (8, -s), (13, s)):
            d.limb(x, by + 6, 90 + ph * 20, 20 - cr, 4, shade(fur, 0.85))
            d.rect(x - 2 + ph * 3, -3, 4, 3, '#303030')
    d.ell(0, by, 17, 10, fur)
    d.ell(2, by + 2, 12, 6, fur2)
    # neck, head, beard, bell
    hx, hy = 16 + 4 * p.reach, by - 16 - 6 * p.cast
    d.line(10, by - 4, hx - 2, hy + 4, 8, fur)
    d.ell(hx, hy, 8, 7, fur)
    d.poly([(hx + 4, hy), (hx + 13, hy + 3), (hx + 4, hy + 6)], fur2)
    d.poly([(hx, hy + 6), (hx + 6, hy + 6), (hx + 2, hy + 16)], '#e0e0f0' if not god else '#ff8090')
    d.ell(hx + 3, hy - 2, 2, 2, eye)
    # big curled horns
    for k in range(10):
        a = math.radians(-120 + k * 36)
        r = 9 - k * 0.5
        d.ell(hx - 4 + math.cos(a) * r, hy - 6 + math.sin(a) * r, 3 - k * 0.15, 3 - k * 0.15, horn)
    if not god:
        d.ell(hx - 4, hy + 12, 4, 4, '#ffd040')
        d.px(hx - 4, hy + 15, '#a07000')
    if p.cast > 0 or god:
        d.ell(hx + 14, hy - 10, 4, 4, '#ff40a0' if god else '#80a0ff')
        d.ell(hx + 14, hy - 10, 2, 2, '#ffffff')


def orc(d, p, x0=0.0, scale=1.0, skin='#a8d8f0', big=True):
    s = p.walk
    cr = p.crouch * 6
    k = scale
    fur, club = '#e8e8f8', '#c8f0ff'
    d.limb(x0 - 6 * k, -24 * k + cr, 100 + s * 18, 24 * k - cr, 8 * k, shade(skin, 0.85))
    d.limb(x0 + 6 * k, -24 * k + cr, 80 - s * 18, 24 * k - cr, 8 * k, skin)
    d.ell(x0, -40 * k + cr, 17 * k, 18 * k, skin)
    d.ell(x0 + 4 * k, -44 * k + cr, 11 * k, 10 * k, shade(skin, 1.2))
    d.rect(x0 - 16 * k, -30 * k + cr, 32 * k, 8 * k, fur)
    for i in range(5):
        d.px(x0 - 14 * k + i * 7 * k, -22 * k + cr, '#b0b0c8')
    hy = -62 * k + cr
    d.ell(x0 + 6 * k, hy, 10 * k, 9 * k, skin)
    d.rect(x0 + 8 * k, hy - 3 * k, 3, 2, '#203060')
    d.line(x0 + 2 * k, hy - 6 * k, x0 + 12 * k, hy - 5 * k, 2, shade(skin, 0.6))
    d.poly([(x0 + 10 * k, hy + 4 * k), (x0 + 12 * k, hy - 1 * k), (x0 + 13 * k, hy + 4 * k)], '#ffffff')
    d.poly([(x0 + 4 * k, hy + 4 * k), (x0 + 5 * k, hy), (x0 + 7 * k, hy + 4 * k)], '#ffffff')
    for i in range(3):
        d.poly([(x0 - 6 * k + i * 5 * k, hy - 8 * k), (x0 - 2 * k + i * 5 * k, hy - 8 * k), (x0 - 4 * k + i * 5 * k, hy - 14 * k)], '#e0f6ff')
    ra = -70 * p.cast + (1 - p.cast) * (50 - 70 * p.reach)
    d.limb(x0 - 14 * k, -50 * k + cr, 110, 22 * k, 7 * k, shade(skin, 0.85))
    tx, ty = d.limb(x0 + 14 * k, -50 * k + cr, ra, 22 * k + 6 * p.reach, 8 * k, skin, bend=-10)
    if big:
        a = math.radians(ra - 70)
        d.line(tx, ty, tx + math.cos(a) * 18 * k, ty + math.sin(a) * 18 * k, 5 * k, club)
        d.ell(tx + math.cos(a) * 18 * k, ty + math.sin(a) * 18 * k, 4 * k, 4 * k, '#ffffff')


def gnash(d, p, form):
    if form == 'awake':
        q = Pose(walk=-p.walk, reach=p.reach * 0.6, cast=p.cast, crouch=p.crouch)
        orc(d, q, x0=-34, scale=0.66, skin='#90c8e8', big=False)
        orc(d, q, x0=-20, scale=0.72, skin='#b0e0f8', big=False)
        orc(d, Pose(walk=p.walk, reach=p.reach * 0.8, cast=p.cast, crouch=p.crouch), x0=26, scale=0.62, skin='#98d0f0', big=False)
    orc(d, p, x0=0, scale=1.0, skin='#a8d8f0')


def erebus(d, p, form):
    storm = form == 'awake'
    robe = '#e8eef8' if not storm else '#4a4a68'
    robe2 = shade(robe, 0.85)
    beard = '#ffffff' if not storm else '#c0c8e0'
    cr = p.crouch * 6
    bob = math.sin(p.walk * 3) * 2
    by = -14 + cr + bob
    # cloud base instead of legs
    for x, r in ((-14, 8), (-4, 10), (8, 9), (16, 6)):
        d.ell(x, by + 2, r, r * 0.7, robe if not storm else '#6a6a88')
    # robe
    d.poly([(-14, by), (14, by), (8, by - 34), (-6, by - 34)], robe)
    d.poly([(-14, by), (-4, by), (-2, by - 30), (-6, by - 34)], robe2)
    # head, beard, hat
    hy = by - 42
    d.ell(4, hy, 7, 7, '#ffe0c8' if not storm else '#b0b8d0')
    d.poly([(-2, hy + 2), (12, hy + 2), (6, hy + 22)], beard)
    d.rect(5, hy - 2, 2, 2, '#304080' if not storm else '#ffff60')
    d.poly([(-8, hy - 4), (16, hy - 4), (2, hy - 30)], '#6a8ad0' if not storm else '#2a2a40')
    d.rect(-9, hy - 6, 26, 3, '#ffe060' if not storm else '#ffff60')
    # arms and staff
    ra = -60 * p.cast + (1 - p.cast) * (40 - 60 * p.reach)
    tx, ty = d.limb(8, by - 28, ra, 18 + 6 * p.reach, 5, robe, bend=-10)
    d.line(tx, ty + 14, tx, ty - 20, 3, '#8a6030')
    d.ell(tx, ty - 22, 4, 4, '#a0e0ff' if not storm else '#ffff80')
    d.limb(-6, by - 28, 120, 16, 5, robe2)
    if storm:
        for x0, y0 in ((-18, hy - 4), (20, hy + 10)):
            d.line(x0, y0, x0 + 4, y0 + 6, 1, '#ffff80')
            d.line(x0 + 4, y0 + 6, x0, y0 + 10, 1, '#ffff80')
        for x, r in ((-10, 9), (4, 12), (18, 8)):
            d.ell(x, hy - 30, r, r * 0.6, '#3a3a50')


def dragon(d, p, x0, k, skin, belly, phase=0.0, fat=1.0):
    s = p.walk * (1 if phase == 0 else -1)
    cr = p.crouch * 5
    d.limb(x0 - 4 * k, -14 * k + cr, 95 + s * 20, 14 * k - cr, 5 * k, shade(skin, 0.85))
    d.limb(x0 + 4 * k, -14 * k + cr, 85 - s * 20, 14 * k - cr, 5 * k, skin)
    d.poly([(x0 - 8 * k * fat, -18 * k + cr), (x0 - 26 * k, -6 * k + cr), (x0 - 10 * k, -12 * k + cr)], skin)
    d.ell(x0, -26 * k + cr, 10 * k * fat, 13 * k, skin)
    d.ell(x0 + 3 * k, -24 * k + cr, 6 * k * fat, 9 * k, belly)
    hy = -44 * k + cr
    d.ell(x0 + 4 * k, hy, 8 * k, 7 * k, skin)
    d.ell(x0 + 10 * k, hy + 2 * k, 5 * k, 4 * k, skin)
    d.rect(x0 + 5 * k, hy - 3 * k, 2, 2, '#ffff60')
    d.px(x0 + 13 * k, hy + 1 * k, '#401010')
    d.poly([(x0, hy - 6 * k), (x0 - 3 * k, hy - 13 * k), (x0 + 3 * k, hy - 7 * k)], '#ffe0a0')
    d.poly([(x0 - 8 * k, -32 * k + cr), (x0 - 18 * k, -42 * k + cr), (x0 - 4 * k, -36 * k + cr)], shade(skin, 0.7))
    ra = -60 * p.cast + (1 - p.cast) * (60 - 70 * p.reach)
    d.limb(x0 + 7 * k, -30 * k + cr, ra, 12 * k + 4 * p.reach, 4 * k, skin)
    if p.reach > 0.5 or p.cast > 0.5:
        for i in range(3):
            d.ell(x0 + 16 * k + i * 5, hy + 2 * k, 3 - i * 0.5, 2, '#ff9020' if i else '#ffe040')


def dragongang(d, p, form):
    fat, thin, small = ('#4aa040', '#c0e090'), ('#8a50c0', '#e0c8ff'), ('#e07020', '#ffd0a0')
    if form == 'awake':
        # stacked on each other's shoulders: fat at the bottom, thin, then small on top
        q = Pose(walk=p.walk, reach=p.reach, cast=p.cast, crouch=p.crouch)
        dragon(d, Pose(walk=p.walk, crouch=p.crouch), 0, 1.1, fat[0], fat[1], fat=1.4)
        d.im.paste(d.im, (0, 0))
        top = D()
        dragon(top, Pose(walk=0, reach=p.reach * 0.5), 0, 1.0, thin[0], thin[1], fat=0.7)
        d.im.alpha_composite(top.im, (2, -44))
        top2 = D()
        dragon(top2, q, 0, 0.75, small[0], small[1], fat=1.0)
        d.im.alpha_composite(top2.im, (5, -86))
        return
    dragon(d, p, -24, 0.95, thin[0], thin[1], phase=1, fat=0.7)
    dragon(d, p, 22, 0.75, small[0], small[1], phase=0, fat=1.0)
    dragon(d, p, 0, 1.0, fat[0], fat[1], phase=1, fat=1.45)


def crunch(d, p, form):
    rock, rock2, eye = '#8a8070', '#6a6050', '#ff3020'
    s = p.walk
    cr = p.crouch * 5
    lunge = 8 * p.reach
    by = -20 + cr
    for x, ph in ((-16, s), (-10, -s), (10 + lunge / 2, -s), (16 + lunge / 2, s)):
        d.limb(x, by + 4, 90 + ph * 22 - (30 * p.reach if x > 0 else 0), 18 - cr, 6, rock2 if ph < 0 else rock)
    d.ell(0 + lunge / 2, by, 20, 10, rock)
    for i in range(6):
        d.poly([(-16 + i * 6 + lunge / 2, by - 6), (-12 + i * 6 + lunge / 2, by - 6), (-14 + i * 6 + lunge / 2, by - 14 - (i % 2) * 3)], rock2)
    d.poly([(-20, by - 2), (-32, by - 12), (-30, by - 6), (-20, by + 4)], rock2)
    hx, hy = 22 + lunge, by - 8
    d.ell(hx, hy, 10, 8, rock)
    gape = 3 + 7 * max(p.reach, p.open)
    d.poly([(hx + 4, hy), (hx + 18, hy - 2), (hx + 18, hy + 2)], rock)
    d.poly([(hx + 4, hy + 2), (hx + 17, hy + 2 + gape), (hx + 6, hy + 6 + gape)], rock2)
    for i in range(3):
        d.poly([(hx + 8 + i * 3, hy + 1), (hx + 10 + i * 3, hy + 1), (hx + 9 + i * 3, hy + 4)], '#ffffff')
    d.ell(hx + 2, hy - 3, 2, 2, eye)
    d.poly([(hx - 6, hy - 6), (hx - 2, hy - 16), (hx + 1, hy - 6)], rock2)
    if form == 'awake':
        cy = hy - 12
        d.poly([(hx - 8, cy + 3), (hx - 8, cy - 5), (hx - 4, cy - 1), (hx, cy - 8), (hx + 4, cy - 1), (hx + 8, cy - 5), (hx + 8, cy + 3)], '#c8f4ff')
        for x in (-4, 0, 4):
            d.px(hx + x, cy, '#ffffff')
        d.ell(hx, cy + 1, 2, 2, '#60c0ff')


def crank(d, p, form):
    shell, shell2, claw = '#7a3ab0', '#a868e0', '#9050c8'
    s = p.walk
    cr = p.crouch * 5
    by = -28 + cr
    for i, x in enumerate((-8, -3, 2, 7)):
        ph = s if i % 2 else -s
        d.line(x, by + 10, x + ph * 4, -2, 2, shell2)
    # segmented tail curled behind
    for i in range(5):
        d.ell(-14 - i * 4, by + 6 + i * 3, 6 - i * 0.6, 4, shell if i % 2 else shell2)
    d.poly([(-34, by + 18), (-40, by + 12), (-38, by + 22)], shell2)
    d.ell(0, by, 12, 14, shell)
    for i in range(3):
        d.line(-10, by - 6 + i * 6, 10, by - 6 + i * 6, 1, shell2)
    hy = by - 18
    d.ell(4, hy, 8, 7, shell)
    for ex in (2, 8):
        d.line(ex, hy - 4, ex + 1, hy - 10, 2, shell2)
        d.ell(ex + 1, hy - 11, 2, 2, '#000000')
    d.line(8, hy - 2, 30, hy - 26, 1, shell2)
    d.line(6, hy - 2, 22, hy - 30, 1, shell2)
    # big claws
    ra = -50 * p.cast + (1 - p.cast) * (20 - 40 * p.reach)
    for side, a0, kk in ((-1, ra + 30, 0.85), (1, ra, 1.0)):
        tx, ty = d.limb(4 + side * 2, by - 6, a0, 18 + 8 * p.reach, 4, shell2)
        gape = 4 + 6 * p.reach
        d.ell(tx + 4, ty, 7 * kk, 5 * kk, claw)
        d.poly([(tx + 4, ty - 2), (tx + 16 * kk, ty - 4 - gape), (tx + 12 * kk, ty)], claw)
        d.poly([(tx + 4, ty + 2), (tx + 16 * kk, ty + 3 + gape / 2), (tx + 12 * kk, ty + 1)], shell2)


def crabnasty(d, p, form):
    shell, shell2, hat = '#d03020', '#ff6a40', '#202028'
    s = p.walk
    cr = p.crouch * 4
    by = -18 + cr
    for side in (-1, 1):
        for i in range(3):
            ph = s if i % 2 else -s
            d.limb(side * 8, by + 4, 90 + side * (30 + i * 15) + ph * 10, 14, 2, shell2, bend=side * 30)
    d.ell(0, by, 18, 10, shell)
    d.ell(0, by - 2, 12, 6, shell2)
    # eye stalks, patch, hat
    for ex, patch in ((-4, True), (6, False)):
        d.line(ex, by - 8, ex, by - 16, 2, shell)
        d.ell(ex, by - 18, 3, 3, '#ffffff' if not patch else '#101010')
        if not patch:
            d.px(ex + 1, by - 18, '#000000')
    d.line(-8, by - 19, 4, by - 17, 1, '#101010')
    d.poly([(-12, by - 22), (14, by - 22), (10, by - 30), (1, by - 34), (-8, by - 30)], hat)
    d.rect(-14, by - 23, 30, 3, hat)
    d.ell(1, by - 28, 2, 2, '#ffffff')
    # claws: one with a hook-shaped blade
    ra = -50 * p.cast + (1 - p.cast) * (10 - 30 * p.reach)
    tx, ty = d.limb(14, by - 2, ra, 14 + 8 * p.reach, 4, shell)
    d.ell(tx + 3, ty, 6, 5, shell)
    d.line(tx + 6, ty - 2, tx + 20 + 6 * p.reach, ty - 10, 2, '#d0d8e0')
    d.line(tx + 4, ty, tx + 8, ty - 1, 2, '#ffd040')
    tx, ty = d.limb(-14, by - 2, 170 - 40 * p.cast, 12, 4, shell2)
    d.ell(tx - 2, ty, 5, 4, shell)


def troggle(d, p, x0=0.0, k=1.0):
    skin = '#7a9a40'
    s = p.walk
    d.limb(x0 - 3 * k, -10 * k, 95 + s * 25, 10 * k, 3 * k, shade(skin, 0.8))
    d.limb(x0 + 3 * k, -10 * k, 85 - s * 25, 10 * k, 3 * k, skin)
    d.ell(x0, -16 * k, 7 * k, 8 * k, skin)
    d.ell(x0 + 2 * k, -27 * k, 7 * k, 6 * k, skin)
    d.poly([(x0 - 4 * k, -29 * k), (x0 - 12 * k, -34 * k), (x0 - 4 * k, -25 * k)], skin)
    d.rect(x0 + 3 * k, -29 * k, 2, 2, '#ffff40')
    d.line(x0 + 4 * k, -14 * k, x0 + 10 * k + 6 * p.reach, -20 * k, 2, '#8a6030')


def bray(d, p, form):
    fur, fur2, armor, horn = '#8a8a96', '#b8b8c4', '#a07030', '#d8d0b0'
    s = p.walk
    cr = p.crouch * 6
    d.limb(-7, -26 + cr, 100 + s * 18, 26 - cr, 7, shade(fur, 0.85))
    d.limb(7, -26 + cr, 80 - s * 18, 26 - cr, 7, fur)
    d.rect(-11, -6, 8, 6, '#303030')
    d.ell(0, -42 + cr, 14, 18, fur)
    d.poly([(-14, -54 + cr), (14, -54 + cr), (12, -30 + cr), (-12, -30 + cr)], armor)
    d.rect(-12, -44 + cr, 24, 3, shade(armor, 1.3))
    hy = -66 + cr
    d.ell(4, hy, 8, 9, fur)
    d.ell(12, hy + 4, 6, 5, fur2)
    d.rect(5, hy - 3, 3, 2, '#200000')
    d.poly([(0, hy - 6), (-6, hy - 26), (4, hy - 8)], fur)
    d.poly([(4, hy - 7), (6, hy - 25), (8, hy - 7)], fur2)
    d.poly([(-4, hy - 4), (-12, hy + 10), (-2, hy + 4)], '#303040')
    mo = 1 + 5 * max(p.reach, p.cast)
    d.line(12, hy + 7, 17, hy + 7 + mo / 2, 2, '#301010')
    ra = -60 * p.cast + (1 - p.cast) * (50 - 70 * p.reach)
    d.limb(-12, -50 + cr, 115, 22, 6, shade(fur, 0.85))
    tx, ty = d.limb(12, -50 + cr, ra, 22 + 6 * p.reach, 7, fur, bend=-12)
    if p.cast > 0.3:
        d.poly([(tx, ty), (tx + 10, ty - 6), (tx + 12, ty - 1), (tx + 2, ty + 3)], horn)
    else:
        d.line(tx, ty, tx + 16, ty - 18, 3, '#7a5020')
        d.poly([(tx + 14, ty - 16), (tx + 22, ty - 26), (tx + 18, ty - 14)], '#d0d8e0')


def catrina(d, p, form):
    fur, fur2, mane, dress = '#8a5ab0', '#b890d8', '#ff60a0', '#4a2a70'
    s = p.walk
    cr = p.crouch * 6
    d.limb(-5, -24 + cr, 100 + s * 18, 24 - cr, 5, shade(fur, 0.85))
    d.limb(5, -24 + cr, 80 - s * 18, 24 - cr, 5, fur)
    # tail
    for i in range(8):
        a = math.radians(160 + i * 12)
        d.ell(-8 + math.cos(a) * i * 2.5, -26 + cr - i * 2 + math.sin(a) * 2, 2.5, 2.5, fur)
    d.poly([(-12, -24 + cr), (12, -24 + cr), (7, -50 + cr), (-7, -50 + cr)], dress)
    d.ell(0, -48 + cr, 8, 8, fur)
    hy = -62 + cr
    d.ell(3, hy, 9, 8, fur)
    d.ell(9, hy + 3, 4, 3, fur2)
    for ex in (-3, 7):
        d.poly([(ex - 4, hy - 4), (ex, hy - 16), (ex + 4, hy - 5)], fur)
        d.poly([(ex - 2, hy - 5), (ex, hy - 12), (ex + 2, hy - 5)], '#ffb0d0')
    d.ell(6, hy - 1, 2, 2, '#ffff40')
    d.px(6, hy - 1, '#000000')
    for i in range(5):
        d.ell(-6 - i * 2, hy - 2 + i * 4, 5, 4, mane)
    d.line(10, hy + 3, 18, hy + 1, 1, '#ffffff')
    d.line(10, hy + 4, 18, hy + 6, 1, '#ffffff')
    ra = -60 * p.cast + (1 - p.cast) * (50 - 70 * p.reach)
    tx, ty = d.limb(6, -46 + cr, ra, 18 + 6 * p.reach, 4, fur, bend=-15)
    d.ell(tx + 2, ty - 3, 3, 4, '#60e0a0')
    d.rect(tx + 1, ty - 9, 2, 3, '#a07040')
    d.limb(-6, -46 + cr, 115, 16, 4, shade(fur, 0.85))


# ============================================================== extras

def extra(name):
    d = D()
    if name == 'magma':
        d.ell(0, 0, 6, 5, '#ff7a10'); d.ell(1, -1, 3, 3, '#ffd040'); d.ell(-5, 2, 2, 2, '#ff4010')
    elif name == 'rock':
        d.poly([(-6, 2), (-4, -4), (2, -6), (6, -1), (4, 4), (-3, 5)], '#7a7a86'); d.poly([(-4, -4), (2, -6), (1, -1), (-3, 0)], '#a0a0aa')
    elif name == 'boulder':
        d.ell(0, 0, 11, 10, '#6e6e7a'); d.ell(-3, -3, 5, 4, '#9a9aa6'); d.line(2, 2, 8, 6, 1, '#4a4a54')
    elif name == 'spell':
        d.ell(0, 0, 6, 6, '#6080ff'); d.ell(0, 0, 3, 3, '#e0e8ff')
    elif name == 'bloodspell':
        d.ell(0, 0, 6, 6, '#c01030'); d.ell(0, 0, 3, 3, '#ff8090')
    elif name == 'icicle':
        d.poly([(-8, -2), (8, 0), (-8, 2)], '#c8f0ff'); d.line(-8, 0, 4, 0, 1, '#ffffff')
    elif name == 'orc':
        orc(d, Pose(walk=0.6, reach=1), 0, 0.62, '#98d0f0', big=False)
    elif name == 'orcb':
        orc(d, Pose(walk=-0.6, reach=1), 0, 0.62, '#b0e0f8', big=False)
    elif name == 'gust':
        for i in range(3):
            d.d.arc([PX - 8 + i * 3, PY - 6 - i * 2, PX + 8 + i * 3, PY + 6 - i * 2], 200, 340, fill=rgb('#e0f0ff'), width=2)
    elif name == 'bolt':
        pts = [(-2, -10), (3, -2), (-1, -1), (4, 10)]
        for a, b in zip(pts, pts[1:]):
            d.line(a[0], a[1], b[0], b[1], 2, '#ffff80')
    elif name == 'fireball':
        d.ell(0, 0, 6, 5, '#ff6010'); d.ell(2, 0, 3, 3, '#ffe040'); d.poly([(-4, -3), (-12, 0), (-4, 3)], '#ff9020')
    elif name == 'tossdragon':
        dragon(d, Pose(reach=1), 0, 0.75, '#e07020', '#ffd0a0')
    elif name == 'pebble':
        d.ell(0, 0, 4, 3, '#8a8070'); d.px(-1, -1, '#b0a898')
    elif name == 'water':
        d.ell(0, 0, 7, 4, '#40a0ff'); d.ell(2, -1, 3, 2, '#c0e8ff'); d.poly([(-6, -2), (-14, 0), (-6, 2)], '#80c0ff')
    elif name == 'bubble':
        d.ell(0, 0, 5, 5, '#a0d8ff'); d.ell(0, 0, 3, 3, '#e0f4ff'); d.px(-2, -2, '#ffffff')
    elif name == 'cannonball':
        d.ell(0, 0, 5, 5, '#303038'); d.px(-2, -2, '#8080a0')
    elif name == 'troggle':
        troggle(d, Pose(walk=0.6, reach=1))
    elif name == 'potion':
        d.ell(0, 2, 5, 5, '#60e0a0'); d.rect(-1, -6, 3, 4, '#c0e0d0'); d.rect(-2, -8, 5, 2, '#a07040'); d.px(-2, 0, '#ffffff')
    elif name == 'feather':
        d.line(-6, 2, 6, -2, 1, '#5a3410'); d.poly([(-4, 1), (5, -3), (4, 0), (-3, 3)], '#7a4a20')
    elif name == 'chompy':
        d.rect(-6, -4, 12, 8, '#9a5a2a'); d.rect(-6, -4, 12, 2, '#ffc030')
        for i in range(3):
            d.poly([(-5 + i * 4, -2), (-2 + i * 4, -2), (-3.5 + i * 4, 1)], '#ffffff')
    else:
        raise ValueError(name)
    im, piv = finish(d.im)
    return im, 'center'


# ============================================================ roster / poses

CHARS = {
    #  id: (drawer, forms, extras, head anchor, horn (magic source) anchor, legLine, emblem colours)
    'lavan': (lavan, [], ['magma', 'rock'], [8, -70], [18, -56], -12, ('#3a1a10', '#ff7a10')),
    'mimic': (mimic, [], ['chompy'], [2, -30], [6, -30], -6, ('#3a2010', '#ffc030')),
    'ruff': (ruff, [], ['feather'], [10, -42], [16, -42], -12, ('#3a2010', '#ffffff')),
    'eminence': (mountain, ['awake'], ['rock', 'boulder'], [4, -40], [30, -40], -4, ('#3a3a48', '#ffd030')),
    'grogar': (grogar, ['awake'], ['spell', 'bloodspell'], [18, -42], [32, -52], -12, ('#1a2a50', '#ffd040')),
    'gnash': (gnash, ['awake'], ['icicle', 'orc', 'orcb'], [8, -62], [24, -60], -12, ('#203a50', '#c8f0ff')),
    'erebus': (erebus, ['awake'], ['gust', 'bolt'], [4, -56], [16, -70], -6, ('#2a3a60', '#e8eef8')),
    'dragongang': (dragongang, ['awake'], ['fireball', 'tossdragon'], [4, -44], [16, -44], -10, ('#1a3a1a', '#ff9020')),
    'crunch': (crunch, ['awake'], ['pebble', 'rock'], [24, -28], [36, -28], -10, ('#3a3020', '#ff3020')),
    'crank': (crank, [], ['water', 'bubble'], [4, -46], [24, -36], -6, ('#2a1040', '#a868e0')),
    'crabnasty': (crabnasty, [], ['cannonball', 'water'], [2, -34], [20, -24], -6, ('#401010', '#ff6a40')),
    'bray': (bray, [], ['troggle', 'rock'], [6, -66], [22, -50], -12, ('#2a2a30', '#d8d0b0')),
    'catrina': (catrina, [], ['potion', 'bubble'], [4, -62], [18, -50], -12, ('#2a1040', '#ff60a0')),
}

# Semantic poses -> (Pose, rotation deg (+ = lean back), drop px)
POSES = {
    'stand': (Pose(), 0, 0),
    'walk1': (Pose(walk=1), 0, 0),
    'walk2': (Pose(walk=-1), 0, 0),
    'reach': (Pose(reach=0.8, walk=0.4), -4, 0),
    'reach2': (Pose(reach=1.0, walk=-0.5, open_=1), -8, 0),
    'low': (Pose(reach=0.8, crouch=0.8, low=True), -4, 0),
    'cast': (Pose(cast=0.7, open_=0.5), 3, 0),
    'cast2': (Pose(cast=1.0, open_=1), 6, 0),
    'hurt': (Pose(walk=0.3), 14, 0),
    'hurt2': (Pose(walk=-0.3, open_=1), 22, 0),
    'down': (Pose(crouch=0.5), 84, -2),
    'air': (Pose(walk=0.6, air=1), -6, 0),
    'cheer': (Pose(cast=1.0, walk=0.2, open_=1), 4, 0),
    'guard': (Pose(cast=0.3, crouch=0.2), 8, 0),
    'lean': (Pose(walk=0.8, reach=0.4), -14, 0),
    'crouch': (Pose(crouch=1), 0, 0),
}

# Template frame names -> semantic pose (baked as <prefix>pose.<name>)
FRAME_POSE = {
    'jab1': 'reach', 'jab2': 'reach2', 'strike1': 'reach', 'strike2': 'reach2', 'strikeW': 'guard', 'jabW': 'guard',
    'buck1': 'reach2', 'buck2': 'reach', 'buck3': 'reach2', 'buckW': 'guard', 'airbuck': 'air', 'airhoof': 'air',
    'stomp1': 'reach2', 'stomp2': 'reach2', 'rise1': 'cheer', 'riseM': 'cast',
    'sweep': 'low', 'crlow1': 'low', 'crkick': 'low', 'crouch': 'crouch',
    'cast0': 'cast', 'cast1': 'cast2', 'cast2': 'cast2', 'super0': 'cast', 'super1': 'cast2',
    'throw0': 'reach', 'throw1': 'reach2', 'throw2': 'cast',
    'hit0': 'hurt', 'hit1': 'hurt2', 'hit2': 'hurt2', 'hitair': 'hurt2', 'hitlow': 'hurt',
    'knockdown': 'down', 'jump': 'air', 'fall': 'air', 'hover': 'air', 'dive': 'lean', 'diveW': 'air',
    'win0': 'cheer', 'win1': 'cheer', 'block': 'guard', 'crouchblock': 'guard',
    'dash': 'lean', 'charge': 'lean', 'backdash': 'hurt',
    'airbuckW': 'air', 'airhoofW': 'air', 'buck0': 'guard', 'crlow0': 'crouch', 'idle0': 'stand', 'idle1': 'stand',
    'jab0': 'guard', 'rise0': 'crouch', 'stomp0': 'guard', 'stompM': 'cast', 'strike0': 'guard', 'sweepW': 'crouch',
    'walk0': 'stand', 'walk3': 'walk2',
}


def emblem(cid, drawer, cols):
    bg, fg = cols
    im = Image.new('RGBA', (31, 31), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    dr.rounded_rectangle([0, 0, 30, 30], radius=6, fill=rgb(fg))
    dr.rounded_rectangle([2, 2, 28, 28], radius=5, fill=rgb(bg))
    d = D()
    drawer(d, Pose(), '')
    body, piv = finish(d.im)
    body.thumbnail((25, 25), Image.NEAREST)
    im.alpha_composite(body, ((31 - body.width) // 2, (31 - body.height) // 2))
    return im


def render(drawer, pose, form):
    p, rot, drop = POSES[pose]
    d = D()
    drawer(d, p, form)
    return finish(d.im, rot, drop)


def main():
    cells = []   # (name, image, pivot)
    aliases = {}  # cell name -> another cell sharing its rect
    meta = {}
    for cid, (drawer, forms, extras, head, horn, leg, cols) in CHARS.items():
        pre = f'{PREFIX}{cid}.'
        for form in [''] + forms:
            fp = pre + (f'{form}.' if form else '')
            cache = {}
            for pose in POSES:
                cache[pose] = render(drawer, pose, form)
            for base in ('stand', 'walk1', 'walk2'):
                cells.append((fp + base, *cache[base]))
            for pose in POSES:
                if pose not in ('stand', 'walk1', 'walk2'):
                    cells.append((f'{fp}p.{pose}', *cache[pose]))
            for frame, pose in FRAME_POSE.items():
                aliases[f'{fp}pose.{frame}'] = fp + (pose if pose in ('stand', 'walk1', 'walk2') else f'p.{pose}')
        cells.append((pre + 'mark', emblem(cid, drawer, cols), 'center'))
        for e in extras:
            im, piv = extra(e)
            cells.append((pre + e, im, piv))
        meta[cid] = {'head': head, 'horn': horn, 'legLine': leg, 'forms': forms, 'extras': extras}

    # Shelf-pack into a 1024-wide sheet.
    W = 1024
    x = y = rowh = 0
    placed = []
    for name, im, piv in cells:
        if x + im.width > W:
            x, y, rowh = 0, y + rowh + 1, 0
        placed.append((name, im, piv, x, y))
        x += im.width + 1
        rowh = max(rowh, im.height)
    H = y + rowh
    sheet = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    out = {}
    for name, im, piv, x, y in placed:
        sheet.paste(im, (x, y))
        out[name] = {'rect': [x, y, im.width, im.height], 'pivot': piv if piv == 'center' else [piv[0], piv[1]]}
    for a, target in aliases.items():
        out[a] = out[target]
    os.makedirs(OUT, exist_ok=True)
    sheet.save(os.path.join(OUT, 'g1b_sheet.png'), optimize=True)
    lines = [f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in out.items()]
    with open(os.path.join(OUT, 'g1b.atlas.json'), 'w') as f:
        f.write('{\n "schema": "mlb.atlas/1",\n "id": "g1bpack",\n "image": "g1b_sheet.png",\n "size": [%d, %d],\n "cells": {\n%s\n }\n}\n' % (W, H, ',\n'.join(lines)))
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sprites.json'), 'w') as f:
        json.dump(meta, f, indent=1)
    print(f'g1b sheet {W}x{H}, {len(cells)} cells')


if __name__ == '__main__':
    main()
