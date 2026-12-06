import type { Daytime } from '../data/daytime';

/** Shadow vector relative to noon (noon = 1/1, to the left). Negative `sx`: the shadow falls to the right. Length grows as the sun gets lower. */
export interface Shadow { sx: number; sy: number }
export interface SunLook { x: number; y: number; drift: number; core: string; mid: string; edge: string }
export interface DaytimeLook {
  /** Sky gradient from top to bottom (stops 0..1). */
  sky: readonly (readonly [number, string])[];
  sun: SunLook | null;
  moon: { x: number; y: number } | null;
  /** Number of visible stars (from the fixed star field). */
  stars: number;
  /** Tint of the cloud sprites (source-atop), null = unchanged. */
  cloudTint: string | null;
  /** Darkening/tint over sea and sand, null = unchanged. */
  seaTint: string | null;
  sandTint: string | null;
  /** null = no shadows (night). */
  shadow: Shadow | null;
}

const NOON_SUN = { core: 'rgba(255,245,200,1)', mid: 'rgba(255,225,130,.9)', edge: 'rgba(255,200,120,0)' };
const LOW_SUN = { core: 'rgba(255,236,190,1)', mid: 'rgba(255,170,90,.9)', edge: 'rgba(255,120,70,0)' };

const LOOKS: Record<Daytime, DaytimeLook> = {
  // Noon = legacy state, pixel-exact (sun 660/110, sky #1b4fa8 → #cfeeff)
  noon: { sky: [[0, '#1b4fa8'], [1, '#cfeeff']], sun: { x: 660, y: 110, drift: 0.85, ...NOON_SUN }, moon: null, stars: 0,
    cloudTint: null, seaTint: null, sandTint: null, shadow: { sx: 1, sy: 1 } },
  afternoon: { sky: [[0, '#2056ad'], [1, '#f2f0d6']], sun: { x: 735, y: 240, drift: 0.85, core: 'rgba(255,240,190,1)', mid: 'rgba(255,205,110,.9)', edge: 'rgba(255,175,100,0)' }, moon: null, stars: 0,
    cloudTint: null, seaTint: null, sandTint: null, shadow: { sx: 1.7, sy: 0.9 } },
  dawn: { sky: [[0, '#2d3f86'], [0.55, '#7d6fb0'], [0.82, '#f0a08a'], [1, '#ffd9a0']], sun: { x: 110, y: 420, drift: 0, ...LOW_SUN }, moon: null, stars: 0,
    cloudTint: 'rgba(255,170,140,.28)', seaTint: 'rgba(120,70,90,.12)', sandTint: 'rgba(150,80,70,.10)', shadow: { sx: -2.2, sy: 0.6 } },
  dusk: { sky: [[0, '#26306e'], [0.5, '#7a4a8a'], [0.8, '#e0654a'], [1, '#ffb36b']], sun: { x: 690, y: 420, drift: 0, ...LOW_SUN }, moon: null, stars: 0,
    cloudTint: 'rgba(255,140,110,.34)', seaTint: 'rgba(120,50,60,.14)', sandTint: 'rgba(150,60,40,.12)', shadow: { sx: 2.2, sy: 0.6 } },
  night: { sky: [[0, '#0b1838'], [0.6, '#1d2f66'], [1, '#5b6495']], sun: null, moon: { x: 250, y: 330 }, stars: 28,
    cloudTint: 'rgba(38,52,96,.8)', seaTint: 'rgba(8,16,48,.35)', sandTint: 'rgba(10,18,50,.32)', shadow: null },
  deepnight: { sky: [[0, '#02050f'], [1, '#0a1434']], sun: null, moon: { x: 540, y: 95 }, stars: 180,
    cloudTint: 'rgba(12,20,48,.85)', seaTint: 'rgba(2,6,24,.5)', sandTint: 'rgba(4,8,28,.45)', shadow: null },
};
export const daytimeLook = (d: Daytime): DaytimeLook => LOOKS[d];

/** Sun centre in world coordinates (the noon/afternoon sun drifts with the zoomed-out camera), null at night. */
export function sunPosition(look: DaytimeLook, viewY0: number): { x: number; y: number } | null {
  return look.sun ? { x: look.sun.x, y: look.sun.y + Math.min(0, viewY0) * look.sun.drift } : null;
}

/** Position of the glitter trail on the sea: below the sun or the moon. */
export function glitterSource(look: DaytimeLook): { x: number; moon: boolean } {
  return look.sun ? { x: look.sun.x, moon: false } : { x: look.moon!.x, moon: true };
}

/** Shadow ellipse of figure and ball: side offset and stretch follow the shadow vector (noon = 0 / 1, so unchanged). */
export function shadowSpan(sh: Shadow): { off: number; scale: number } {
  return { off: -6 * (sh.sx - 1), scale: 1 + 0.3 * (Math.abs(sh.sx) - 1) };
}

// Fixed star field (own LCG, no Rng: positions must never depend on the match); world coordinates reach past the court width
export interface Star { x: number; y: number; r: number; p: number }
export const STAR_FIELD: readonly Star[] = (() => {
  let s = 12345;
  const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  return Array.from({ length: 180 }, () => ({ x: -500 + r() * 1800, y: -400 + r() * 825, r: 0.6 + r() * 1.1, p: r() * 6.3 }));
})();
