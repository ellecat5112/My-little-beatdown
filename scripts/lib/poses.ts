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
  hitlow: withCrouch({ rot: 8, about: 'hip' }),
  hitair: { ground: false, rot: 30, about: 'center', front: { a: 70, k: -40 }, farFront: { a: 50, k: -30 }, rear: { a: -50, k: 40 }, farRear: { a: -35, k: 30 } },
  knockdown: { rot: -2, about: 'center', front: { a: 85, k: -170 }, farFront: { a: 80, k: -165 }, rear: { a: -85, k: 170 }, farRear: { a: -80, k: 165 } },
  rise0: crouch,
  win0: { rot: 28, about: 'hip', front: { a: 70, k: -90 }, farFront: { a: 55, k: -80 }, rear: { a: -6 }, farRear: { a: 4 } },
  win1: { rot: 38, about: 'hip', front: { a: 95, k: -60 }, farFront: { a: 80, k: -95 }, rear: { a: -8 }, farRear: { a: 6 } },

  // ---- standing attacks
  jab0: { rot: 3, about: 'hip', front: { a: 45, k: -100 } },
  jab1: { rot: -2, about: 'hip', dx: 2, front: { a: 82, k: -4 }, rear: { a: -12 }, farRear: { a: -4 } },
  strike0: { rot: 9, about: 'hip', front: { a: 65, k: -120 }, farFront: { a: 5 } },
  strike1: { rot: 5, about: 'hip', dx: 3, front: { a: 110, k: -10 }, farFront: { a: 12 }, rear: { a: -14 }, farRear: { a: -6 } },
  buck0: { flip: true, rot: -6, about: 'shoulder', rear: { a: 20, k: -20 }, farRear: { a: 12, k: -10 } },
  buck1: { flip: true, rot: -22, about: 'shoulder', rear: { a: -100, k: 8 }, farRear: { a: -86, k: 4 }, front: { a: -6 }, farFront: { a: 4 } },
  buck2: { flip: true, rot: -8, about: 'shoulder', rear: { a: -40 }, farRear: { a: -28 } },
  stomp0: { rot: 32, about: 'hip', front: { a: 60, k: -100 }, farFront: { a: 50, k: -90 }, rear: { a: -4 }, farRear: { a: 6 } },
  stomp1: { rot: -4, about: 'hip', dx: 4, front: { a: 28 }, farFront: { a: 18 }, rear: { a: -18 }, farRear: { a: -10 } },
  throw0: { rot: -3, about: 'hip', dx: 3, front: { a: 55, k: -40 }, farFront: { a: 45, k: -35 } },
  throw1: { rot: 24, about: 'hip', front: { a: 80, k: -70 }, farFront: { a: 65, k: -60 }, rear: { a: -6 }, farRear: { a: 4 } },
  charge: { rot: -8, about: 'center', dx: 3, front: { a: 55 }, farFront: { a: 40, k: -30 }, rear: { a: -50 }, farRear: { a: -35, k: 20 } },

  // ---- crouching attacks
  crlow0: crouch,
  crlow1: withCrouch({ rot: -2, about: 'hip', front: { a: 85, k: -6 } }),
  crkick: withCrouch({ rot: -6, about: 'hip', front: { a: 95, k: 0 } }),
  sweep: withCrouch({ flip: true, rear: { a: -95, k: 5 } }),
  rise1: { rot: 36, about: 'hip', front: { a: 120, k: -20 }, farFront: { a: 85, k: -70 }, rear: { a: -10 }, farRear: { a: 4 } },

  // ---- air attacks
  airhoof: { ground: false, rot: -8, about: 'center', front: { a: 75, k: -5 }, farFront: { a: 50, k: -90 }, rear: { a: -40, k: 100 }, farRear: { a: -30, k: 90 } },
  airbuck: { ground: false, flip: true, rot: -18, about: 'center', rear: { a: -100 }, farRear: { a: -85 }, front: { a: 45, k: -90 }, farFront: { a: 35, k: -80 } },
  dive: { ground: false, rot: -35, about: 'center', front: { a: 40 }, farFront: { a: 28 }, rear: { a: -70, k: 110 }, farRear: { a: -60, k: 100 } },

  // ---- magic (glow added at runtime from the template recipe)
  cast0: { rot: 5, about: 'hip', front: { a: 10 }, farFront: { a: -4 } },
  cast1: { rot: 2, about: 'hip', dx: 2, front: { a: 35, k: -60 } },
  // Small tilt only: the glow is placed at the unrotated horn anchor.
  super0: { rot: 6, about: 'hip', front: { a: 78, k: -112 }, farFront: { a: 40, k: -80 }, rear: { a: -8 }, farRear: { a: 2 } },
};
