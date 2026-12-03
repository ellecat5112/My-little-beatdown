/**
 * The fighting poses baked by `npm run sprites -- bake`, one entry per sprite
 * name of the base pony template (see poseRig.ts for the conventions:
 * degrees, counter-clockwise; legs 0 = straight down, + = hoof forward;
 * front knees bend with a negative k, hind hocks with a positive k).
 *
 * Effects (glows, tints) are not baked: the template's recipe ops of those
 * kinds are applied on top of the baked frame at runtime.
 */
import type { LegPose, PoseSpec } from './poseRig';

const FOLD_F: LegPose = { a: 68, k: -136 };
const FOLD_R: LegPose = { a: -64, k: 128 };
const crouch: PoseSpec = { front: FOLD_F, farFront: FOLD_F, rear: FOLD_R, farRear: FOLD_R };
const withCrouch = (s: PoseSpec): PoseSpec => ({ ...crouch, ...s });

export const POSES: Record<string, PoseSpec> = {
  // ---- movement
  crouch,
  jump: { ground: false, rot: 8, about: 'center', front: { a: 70, k: -130 }, farFront: { a: 55, k: -115 }, rear: { a: -40, k: 110 }, farRear: { a: -28, k: 95 } },
  fall: { ground: false, rot: -6, about: 'center', front: { a: 25, k: -25 }, farFront: { a: 12, k: -15 }, rear: { a: -25, k: 30 }, farRear: { a: -12, k: 20 } },
  dash: { rot: -5, about: 'center', front: { a: 50 }, farFront: { a: 32, k: -25 }, rear: { a: -45 }, farRear: { a: -28, k: 25 } },
  backdash: { ground: false, rot: 8, about: 'hip', front: { a: 35, k: -60 }, farFront: { a: 25, k: -50 }, rear: { a: 10 }, farRear: { a: 4 } },
  hover: { ground: false, rot: -4, about: 'center', front: { a: 40, k: -80 }, farFront: { a: 28, k: -70 }, rear: { a: -30, k: 60 }, farRear: { a: -20, k: 50 } },

  // ---- defence and reactions
  block: { rot: 6, about: 'hip', front: { a: 75, k: -110 }, rear: { a: -8 }, farRear: { a: -8 } },
  crouchblock: withCrouch({ rot: 4, about: 'hip', front: { a: 80, k: -125 } }),
  hit0: { rot: 10, about: 'hip', dx: -1, front: { a: 18 }, farFront: { a: 12 }, rear: { a: 10 }, farRear: { a: 6 } },
  hit1: { rot: 18, about: 'hip', dx: -2, front: { a: 30, k: -10 }, farFront: { a: 22 }, rear: { a: 18 }, farRear: { a: 12 } },
  hit2: { rot: 28, about: 'hip', dx: -3, front: { a: 44, k: -20 }, farFront: { a: 34, k: -10 }, rear: { a: 24 }, farRear: { a: 16 } },
  hitlow: withCrouch({ rot: 8, about: 'hip' }),
  hitair: { ground: false, rot: 30, about: 'center', front: { a: 70, k: -40 }, farFront: { a: 50, k: -30 }, rear: { a: -50, k: 40 }, farRear: { a: -35, k: 30 } },
  knockdown: { rot: -2, about: 'center', front: { a: 85, k: -170 }, farFront: { a: 80, k: -165 }, rear: { a: -85, k: 170 }, farRear: { a: -80, k: 165 } },
  rise0: crouch,
  win0: { rot: 28, about: 'hip', front: { a: 70, k: -90 }, farFront: { a: 55, k: -80 }, rear: { a: -6 }, farRear: { a: 4 } },
  win1: { rot: 38, about: 'hip', front: { a: 95, k: -60 }, farFront: { a: 80, k: -95 }, rear: { a: -8 }, farRear: { a: 6 } },

  // ---- standing attacks
  jab0: { rot: 3, about: 'hip', front: { a: 45, k: -100 } },
  jabW: { rot: 7, about: 'hip', dx: -1, front: { a: 28, k: -128 }, rear: { a: 4 }, farRear: { a: 2 } },
  jab1: { rot: -2, about: 'hip', dx: 2, front: { a: 82, k: -4 }, rear: { a: -12 }, farRear: { a: -4 }, smear: { front: [44, 62] } },
  jab2: { rot: -5, about: 'hip', dx: 3, front: { a: 92, k: -2 }, rear: { a: -18 }, farRear: { a: -8 } },
  strike0: { rot: 9, about: 'hip', front: { a: 65, k: -120 }, farFront: { a: 5 } },
  strikeW: { rot: 15, about: 'hip', dx: -2, front: { a: 42, k: -132 }, farFront: { a: -6 }, rear: { a: 2 }, farRear: { a: 4 } },
  strike1: { rot: 5, about: 'hip', dx: 3, front: { a: 110, k: -10 }, farFront: { a: 12 }, rear: { a: -14 }, farRear: { a: -6 }, smear: { front: [62, 86] } },
  strike2: { rot: -3, about: 'hip', dx: 5, front: { a: 96, k: -36 }, farFront: { a: 20 }, rear: { a: -22 }, farRear: { a: -12 } },
  buck0: { flip: true, rot: -6, about: 'shoulder', rear: { a: 20, k: -20 }, farRear: { a: 12, k: -10 } },
  buckW: { flip: true, rot: 8, about: 'shoulder', rear: { a: 34, k: -46 }, farRear: { a: 26, k: -36 }, front: { a: 8, k: -16 }, farFront: { a: 4 } },
  buck1: { flip: true, rot: -22, about: 'shoulder', rear: { a: -100, k: 8 }, farRear: { a: -86, k: 4 }, front: { a: -6 }, farFront: { a: 4 }, smear: { rear: [-40, -68] } },
  buck3: { flip: true, rot: -28, about: 'shoulder', rear: { a: -116, k: 14 }, farRear: { a: -100, k: 8 }, front: { a: -10 }, farFront: { a: 2 } },
  buck2: { flip: true, rot: -8, about: 'shoulder', rear: { a: -40 }, farRear: { a: -28 } },
  stomp0: { rot: 32, about: 'hip', front: { a: 60, k: -100 }, farFront: { a: 50, k: -90 }, rear: { a: -4 }, farRear: { a: 6 } },
  stompM: { rot: 16, about: 'hip', dx: 2, front: { a: 48, k: -62 }, farFront: { a: 38, k: -54 }, rear: { a: -8 }, farRear: { a: 2 } },
  stomp1: { rot: -4, about: 'hip', dx: 4, front: { a: 28 }, farFront: { a: 18 }, rear: { a: -18 }, farRear: { a: -10 }, smear: { front: [52, 40] } },
  stomp2: { rot: -7, about: 'hip', dx: 5, front: { a: 20 }, farFront: { a: 14 }, rear: { a: -24 }, farRear: { a: -14 } },
  throw0: { rot: -3, about: 'hip', dx: 3, front: { a: 55, k: -40 }, farFront: { a: 45, k: -35 } },
  throw1: { rot: 24, about: 'hip', front: { a: 80, k: -70 }, farFront: { a: 65, k: -60 }, rear: { a: -6 }, farRear: { a: 4 } },
  throw2: { rot: 34, about: 'hip', dx: 2, front: { a: 104, k: -50 }, farFront: { a: 88, k: -60 }, rear: { a: -10 }, farRear: { a: 2 }, smear: { front: [60, 80] } },
  charge: { rot: -8, about: 'center', dx: 3, front: { a: 55 }, farFront: { a: 40, k: -30 }, rear: { a: -50 }, farRear: { a: -35, k: 20 } },

  // ---- crouching attacks
  crlow0: crouch,
  crlow1: withCrouch({ rot: -2, about: 'hip', front: { a: 85, k: -6 }, smear: { front: [58] } }),
  crkick: withCrouch({ rot: -6, about: 'hip', front: { a: 95, k: 0 }, smear: { front: [55, 76] } }),
  sweepW: withCrouch({ flip: true, rot: 4, about: 'hip', rear: { a: -28, k: 40 } }),
  sweep: withCrouch({ flip: true, rear: { a: -95, k: 5 }, smear: { rear: [-45, -70] } }),
  riseM: { rot: 16, about: 'hip', front: { a: 82, k: -70 }, farFront: { a: 60, k: -80 }, rear: { a: -4 }, farRear: { a: 2 } },
  rise1: { rot: 36, about: 'hip', front: { a: 120, k: -20 }, farFront: { a: 85, k: -70 }, rear: { a: -10 }, farRear: { a: 4 }, smear: { front: [80, 100] } },

  // ---- air attacks
  airhoofW: { ground: false, rot: 6, about: 'center', front: { a: 30, k: -125 }, farFront: { a: 40, k: -110 }, rear: { a: -40, k: 100 }, farRear: { a: -30, k: 90 } },
  airhoof: { ground: false, rot: -8, about: 'center', front: { a: 75, k: -5 }, farFront: { a: 50, k: -90 }, rear: { a: -40, k: 100 }, farRear: { a: -30, k: 90 }, smear: { front: [36, 56] } },
  airbuckW: { ground: false, flip: true, rot: 6, about: 'center', rear: { a: 10, k: -40 }, farRear: { a: 4, k: -30 }, front: { a: 45, k: -90 }, farFront: { a: 35, k: -80 } },
  airbuck: { ground: false, flip: true, rot: -18, about: 'center', rear: { a: -100 }, farRear: { a: -85 }, front: { a: 45, k: -90 }, farFront: { a: 35, k: -80 }, smear: { rear: [-40, -70] } },
  diveW: { ground: false, rot: 14, about: 'center', front: { a: 70, k: -120 }, farFront: { a: 60, k: -110 }, rear: { a: -50, k: 110 }, farRear: { a: -40, k: 100 } },
  dive: { ground: false, rot: -35, about: 'center', front: { a: 40 }, farFront: { a: 28 }, rear: { a: -70, k: 110 }, farRear: { a: -60, k: 100 }, smear: { front: [64, 52] } },

  // ---- magic (glow added at runtime from the template recipe)
  cast0: { rot: 5, about: 'hip', front: { a: 10 }, farFront: { a: -4 } },
  cast1: { rot: 2, about: 'hip', dx: 2, front: { a: 35, k: -60 } },
  cast2: { rot: -5, about: 'hip', dx: 4, front: { a: 62, k: -18 }, rear: { a: -14 }, farRear: { a: -6 } },
  // Small tilt only: the glow is placed at the unrotated horn anchor.
  super0: { rot: 6, about: 'hip', front: { a: 78, k: -112 }, farFront: { a: 40, k: -80 }, rear: { a: -8 }, farRear: { a: 2 } },
  super1: { rot: 10, about: 'hip', front: { a: 100, k: -96 }, farFront: { a: 70, k: -100 }, rear: { a: -10 }, farRear: { a: 2 } },
};
