/**
 * Pose rig: turns one standing pony frame into limb-posed fighting frames.
 *
 * The standing frame is split into a BODY (everything except the two visible
 * legs below the belly) and two LIMBS (near front leg, near rear leg), each
 * cut at the hip and split at the knee. A pose then:
 *
 *   1. moves / rotates the body (about the hip, the shoulder or its centre),
 *   2. re-attaches each leg at its transformed hip with a world angle for the
 *      upper leg and a knee bend for the lower leg,
 *   3. draws the far legs (hidden behind the near ones when standing) as
 *      shaded copies with their own angles,
 *   4. optionally drops the result back onto the ground and mirrors it.
 *
 * Rotation is RotSprite-style (Scale2x twice, rotate, sample the centres), so
 * no new colours are created and palette swaps keep working. Far-leg shading
 * picks darker colours that already exist in the sprite, for the same reason.
 *
 * Angles are degrees, counter-clockwise on screen. For a leg 0 = straight
 * down and positive swings the hoof forward (towards the face); for the body
 * positive lifts the nose.
 */
import { blankPix, type Pix } from '../../src/engine/render/spriteForge';

export interface LegPose {
  /** World angle of the upper leg. */
  a: number;
  /** Knee bend: extra angle of the lower leg relative to the upper leg. */
  k?: number;
}

export interface PoseSpec {
  rot?: number;
  about?: 'hip' | 'shoulder' | 'center';
  dx?: number;
  dy?: number;
  front?: LegPose;
  rear?: LegPose;
  /** Far legs default to standing straight (hidden behind the near legs). */
  farFront?: LegPose;
  farRear?: LegPose;
  /** Drop the lowest pixel back onto the ground line (default true). */
  ground?: boolean;
  /** Mirror around the pivot (turned around, e.g. bucks). */
  flip?: boolean;
  /**
   * Motion smear: earlier upper-leg angles of the swinging near leg, drawn
   * as dithered, shaded ghost legs behind the body (cartoon "multiple
   * limbs"), so a strike reads as a fast swing rather than a still pose.
   */
  smear?: { front?: number[]; rear?: number[] };
}

export interface RigAnchors {
  legLine: number;
  front: number;
  rear: number;
}

interface Limb {
  /** 4x (Scale2x twice) images of the upper and lower leg. */
  upper: Pix;
  lower: Pix;
  /** Hip point inside `upper` and knee point inside `lower` (1x image coords). */
  upperOrigin: [number, number];
  lowerOrigin: [number, number];
  /** Hip joint in the source frame (pivot-relative, float). */
  hip: [number, number];
  /** Knee offset from the hip in the source frame. */
  knee: [number, number];
}

export interface Rig {
  body: Pix;
  front: Limb;
  rear: Limb;
  shade: Map<number, number>;
}

const A = (c: number) => c >>> 24;
const OPAQUE = (c: number) => A(c) >= 16;

// ------------------------------------------------------------ pixel helpers

function get(p: Pix, x: number, y: number): number {
  return x < 0 || y < 0 || x >= p.w || y >= p.h ? 0 : p.data[y * p.w + x]!;
}

/** Scale2x / EPX: doubles resolution without inventing colours. */
function scale2x(p: Pix): Pix {
  const o = blankPix(p.w * 2, p.h * 2, p.px * 2, p.py * 2);
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      const P = get(p, x, y);
      const a = get(p, x, y - 1);
      const b = get(p, x + 1, y);
      const c = get(p, x - 1, y);
      const d = get(p, x, y + 1);
      let e1 = P, e2 = P, e3 = P, e4 = P;
      if (c === a && c !== d && a !== b) e1 = a;
      if (a === b && a !== c && b !== d) e2 = b;
      if (d === c && d !== b && c !== a) e3 = c;
      if (b === d && b !== a && d !== c) e4 = d;
      const i = y * 2 * o.w + x * 2;
      o.data[i] = e1;
      o.data[i + 1] = e2;
      o.data[i + o.w] = e3;
      o.data[i + o.w + 1] = e4;
    }
  }
  return o;
}

/**
 * Draw `src` rotated by `deg` (CCW) so that its point `sx,sy` (image coords,
 * float) lands on `dx,dy` of `dst` (image coords). Only opaque pixels are drawn.
 * `shade` maps colours (far legs).
 */
function blit(dst: Pix, src4: Pix, sx: number, sy: number, dx: number, dy: number, deg: number, shade: Map<number, number> | null, dither = false): number {
  let lowest = -1;
  const t = (deg * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const sw = src4.w / 4;
  const sh = src4.h / 4;
  // Destination bounds: transform the source corners.
  const corners = [[0, 0], [sw, 0], [0, sh], [sw, sh]].map(([x, y]) => {
    const ux = x! - sx;
    const uy = y! - sy;
    return [dx + ux * cos + uy * sin, dy - ux * sin + uy * cos];
  });
  const x0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]!))) - 1);
  const x1 = Math.min(dst.w - 1, Math.ceil(Math.max(...corners.map((c) => c[0]!))) + 1);
  const y0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]!))) - 1);
  const y1 = Math.min(dst.h - 1, Math.ceil(Math.max(...corners.map((c) => c[1]!))) + 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      // Inverse rotation of the destination pixel centre.
      const vx = x + 0.5 - dx;
      const vy = y + 0.5 - dy;
      const ux = vx * cos - vy * sin;
      const uy = vx * sin + vy * cos;
      const qx = Math.floor((sx + ux) * 4);
      const qy = Math.floor((sy + uy) * 4);
      const c = get(src4, qx, qy);
      if (!OPAQUE(c)) continue;
      if (dither && ((x + y) & 1)) continue;
      dst.data[y * dst.w + x] = shade?.get(c) ?? c;
      if (y > lowest) lowest = y;
    }
  }
  return lowest;
}

function lum(c: number): number {
  return 0.299 * (c & 255) + 0.587 * ((c >>> 8) & 255) + 0.114 * ((c >>> 16) & 255);
}

/** For every colour, a darker colour of the same sprite (or itself). */
function shadeMap(p: Pix): Map<number, number> {
  const colors = [...new Set([...p.data].filter(OPAQUE))];
  const out = new Map<number, number>();
  for (const c of colors) {
    const target = [(c & 255) * 0.78, ((c >>> 8) & 255) * 0.78, ((c >>> 16) & 255) * 0.78];
    let best = c;
    let bestD = Infinity;
    for (const d of colors) {
      if (lum(d) >= lum(c) * 0.95 || lum(d) < lum(c) * 0.45) continue;
      const e = (d & 255) - target[0]!, f = ((d >>> 8) & 255) - target[1]!, g = ((d >>> 16) & 255) - target[2]!;
      const dist = e * e + f * f + g * g;
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    // Only accept a reasonably close darker shade; otherwise keep the colour.
    out.set(c, bestD < 60 * 60 ? best : c);
  }
  return out;
}

// --------------------------------------------------------------------- rig

/** Split a standing frame into body + near legs. */
export function buildRig(stand: Pix, anchors: RigAnchors): Rig {
  const cutY = stand.py + anchors.legLine;
  const scanY = stand.py - 3;
  // Runs of opaque pixels on the scan row: the visible legs (and maybe a tail tip).
  const runs: Array<[number, number]> = [];
  for (let x = 0; x < stand.w; x++) {
    if (!OPAQUE(get(stand, x, scanY))) continue;
    let e = x;
    while (OPAQUE(get(stand, e + 1, scanY))) e++;
    runs.push([x, e]);
    x = e;
  }
  const near = (ax: number) => {
    const want = stand.px + ax;
    let best = runs[0];
    for (const r of runs) if (Math.abs((r[0] + r[1]) / 2 - want) < Math.abs((best![0] + best![1]) / 2 - want)) best = r;
    if (!best) throw new Error('no legs found on the scan row');
    return best;
  };
  const frontRun = near(anchors.front);
  const rearRun = near(anchors.rear);
  if (frontRun === rearRun) throw new Error('front and rear leg resolve to the same pixels');

  const body = { ...stand, data: stand.data.slice() };
  const limb = (run: [number, number]): Limb => {
    // Flood the leg pixels below the cut, kept near the run's columns.
    const lo = run[0] - 3;
    const hi = run[1] + 3;
    const mask = new Uint8Array(stand.w * stand.h);
    const stack: Array<[number, number]> = [];
    for (let x = run[0]; x <= run[1]; x++) stack.push([x, scanY]);
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (x < lo || x > hi || y < cutY || y >= stand.h || mask[y * stand.w + x] || !OPAQUE(get(stand, x, y))) continue;
      mask[y * stand.w + x] = 1;
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    let mx0 = stand.w, mx1 = -1, my1 = -1;
    for (let y = cutY; y < stand.h; y++) {
      for (let x = lo; x <= hi; x++) {
        if (!mask[y * stand.w + x]) continue;
        mx0 = Math.min(mx0, x);
        mx1 = Math.max(mx1, x);
        my1 = Math.max(my1, y);
      }
    }
    const overlap = 2;
    const top = cutY - overlap;
    const len = my1 - cutY + 1;
    const kneeRow = cutY + Math.round(len * 0.5);
    const cut = (y0: number, y1: number, withBody: boolean): Pix => {
      const out = blankPix(mx1 - mx0 + 1, y1 - y0 + 1, 0, 0);
      for (let y = y0; y <= y1; y++) {
        for (let x = mx0; x <= mx1; x++) {
          const m = y >= cutY ? mask[y * stand.w + x] : withBody ? 1 : 0;
          if (m) out.data[(y - y0) * out.w + (x - mx0)] = get(stand, x, y);
        }
      }
      return out;
    };
    const upper = cut(top, kneeRow, true);
    const lower = cut(kneeRow - 1, my1, false);
    for (let y = cutY; y < stand.h; y++) for (let x = lo; x <= hi; x++) if (mask[y * stand.w + x]) body.data[y * stand.w + x] = 0;
    const cx = (mx0 + mx1 + 1) / 2;
    return {
      upper: scale2x(scale2x(upper)),
      lower: scale2x(scale2x(lower)),
      // The upper image starts at row `top`, the lower one a row above the knee.
      upperOrigin: [cx - mx0, cutY - 1 - top],
      lowerOrigin: [cx - mx0, 1],
      hip: [cx - stand.px, cutY - 1 - stand.py],
      knee: [0, kneeRow - (cutY - 1)],
    };
  };
  const front = limb(frontRun);
  const rear = limb(rearRun);
  return { body, front, rear, shade: shadeMap(stand) };
}

function rotPt(x: number, y: number, deg: number): [number, number] {
  const t = (deg * Math.PI) / 180;
  return [x * Math.cos(t) + y * Math.sin(t), -x * Math.sin(t) + y * Math.cos(t)];
}

/** Render a pose onto a canvas of `w`x`h` with the pivot at `px`,`py`. */
export function renderPose(rig: Rig, spec: PoseSpec, w = 96, h = 80, px = 48, py = 64): Pix {
  const out = blankPix(w, h, px, py);
  const rot = spec.rot ?? 0;
  const front = rig.front;
  const rear = rig.rear;
  const pivotRel: [number, number] =
    spec.about === 'shoulder' ? front.hip : spec.about === 'hip' ? rear.hip : [(front.hip[0] + rear.hip[0]) / 2, -20];
  const dx = spec.dx ?? 0;
  const dy = spec.dy ?? 0;
  /** Body transform of a pivot-relative point. */
  const xf = (p: [number, number]): [number, number] => {
    const [rx, ry] = rotPt(p[0] - pivotRel[0], p[1] - pivotRel[1], rot);
    return [rx + pivotRel[0] + dx, ry + pivotRel[1] + dy];
  };
  let hoofY = -1;
  const drawLeg = (l: Limb, pose: LegPose, shade: Map<number, number> | null, dither = false) => {
    const hip = xf(l.hip);
    const k = pose.k ?? 0;
    // Knee position: the knee offset rotated by the upper-leg angle.
    const [kx, ky] = rotPt(l.knee[0], l.knee[1], pose.a);
    // Lower first (the upper leg's joint covers the seam).
    const a = blit(out, l.lower, l.lowerOrigin[0], l.lowerOrigin[1], px + hip[0] + kx, py + hip[1] + ky, pose.a + k, shade, dither);
    const b = blit(out, l.upper, l.upperOrigin[0], l.upperOrigin[1], px + hip[0], py + hip[1], pose.a, shade, dither);
    if (!dither) hoofY = Math.max(hoofY, a, b);
  };
  const stand: LegPose = { a: 0 };
  // Far legs behind the body.
  drawLeg(rear, spec.farRear ?? stand, rig.shade);
  drawLeg(front, spec.farFront ?? stand, rig.shade);
  // Smear ghosts of the swinging near legs (same knee bend as the final pose).
  for (const a of spec.smear?.rear ?? []) drawLeg(rear, { a, k: spec.rear?.k ?? 0 }, rig.shade, true);
  for (const a of spec.smear?.front ?? []) drawLeg(front, { a, k: spec.front?.k ?? 0 }, rig.shade, true);
  // Body.
  const body4 = scale2x(scale2x(rig.body));
  const bp = xf(pivotRel);
  blit(out, body4, rig.body.px + pivotRel[0], rig.body.py + pivotRel[1], px + bp[0], py + bp[1], rot, null);
  // Near legs in front.
  drawLeg(rear, spec.rear ?? stand, null);
  drawLeg(front, spec.front ?? stand, null);

  let res = out;
  // Stand on the lowest hoof (a long tail may hang lower than the legs).
  if ((spec.ground ?? true) && hoofY >= 0 && hoofY !== py) res = shiftY(res, py - hoofY);
  if (spec.flip) res = flipAround(res);
  return res;
}

function shiftY(p: Pix, s: number): Pix {
  const o = blankPix(p.w, p.h, p.px, p.py);
  for (let y = 0; y < p.h; y++) {
    const ny = y + s;
    if (ny < 0 || ny >= p.h) continue;
    o.data.set(p.data.subarray(y * p.w, (y + 1) * p.w), ny * p.w);
  }
  return o;
}

/** Mirror around the pivot column. */
function flipAround(p: Pix): Pix {
  const o = blankPix(p.w, p.h, p.px, p.py);
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      const nx = 2 * p.px - x;
      if (nx >= 0 && nx < p.w) o.data[y * p.w + nx] = p.data[y * p.w + x]!;
    }
  }
  return o;
}
