import type { Anchor } from './types';

/** Achsenparallele Box in Anker-Koordinaten (px bei scale 1, rot 0; Ursprung = Ankerpunkt). */
export interface Box { x0: number; y0: number; x1: number; y1: number }

/**
 * Slot-Rahmen je Anker: Raum, in dem ein Teil zeichnen darf (Anker-px bei scale 1, beide Blickrichtungen).
 * Zeilen sind die Hüllen der vorhandenen Teile plus 1–2 px Luft; eine Erweiterung ist eine Designentscheidung,
 * kein Weg, ein zu großes Teil durchzuwinken.
 */
export const SLOT_FRAMES: Record<Anchor, Box> = {
  hair: { x0: -34, y0: -12, x1: 34, y1: 38 },
  'head-top': { x0: -48, y0: -42, x1: 48, y1: 18 },
  'eye-line': { x0: -24, y0: -10, x1: 24, y1: 8 },
  mouth: { x0: -18, y0: -8, x1: 18, y1: 14 },
  // Körpermitte bei y −42: der Rahmen reicht bis zum Fußpunkt (lokal y 42) plus Konturluft.
  body: { x0: -42, y0: -16, x1: 42, y1: 44 },
  neck: { x0: -30, y0: -6, x1: 30, y1: 14 },
};

/** The explicitly requested full Santa beard (#1067) hangs onto the chest. Maintainer ruling 2026-11-21 (#1273):
 * the lion mane is clearly bigger than the afro and frames the whole head from behind; the earmuffs sit on the head
 * sides at eye height, below the hat frame. Their own envelopes do not relax the shared slot limits. */
const PART_FRAMES: Readonly<Record<string, Box>> = {
  santabeard: { x0: -28, y0: -8, x1: 28, y1: 38 },
  lionmane: { x0: -42, y0: -17, x1: 42, y1: 44 },
  earmuffs: { x0: -48, y0: -42, x1: 48, y1: 30 },
  // #1591: approved V3 spans both cheeks below the shared eyewear envelope.
  freckles: { x0: -31, y0: -10, x1: 31, y1: 17 },
};
/** Issue that asked for each own envelope; the contact sheet names it. */
export const PART_FRAME_ISSUE: Readonly<Record<string, string>> = { santabeard: '#1067', lionmane: '#1273', earmuffs: '#1273', freckles: '#1591' };
export const fitFrameFor = (part: string, anchor: Anchor): Box => PART_FRAMES[part] ?? SLOT_FRAMES[anchor];

/** Verständliche Meldungen, wenn `drawn` den Rahmen verlässt; leer = passt. `drawn === null`: Teil zeichnet nichts. */
export function fitViolations(drawn: Box | null, frame: Box, tol = 1, part?: string): string[] {
  if (!drawn) return ['Teil zeichnet nichts (leere Fläche am Anker)'];
  const out: string[] = [];
  const over = (side: string, px: number) => { if (px > tol) out.push(`ragt ${Math.round(px * 10) / 10} px über den Slot-Rahmen nach ${side}`); };
  over('links', frame.x0 - drawn.x0); over('rechts', drawn.x1 - frame.x1);
  // #1573 decision 7199356119 (2026-11-26): aviatorcap may sit at +3.
  // Only its canonical head frame gets 1 extra bottom px; preview crops stay unchanged.
  const bottomAllowance = part === 'aviatorcap' && frame === SLOT_FRAMES['head-top'] ? 1 : 0;
  over('oben', frame.y0 - drawn.y0); over('unten', drawn.y1 - frame.y1 - bottomAllowance);
  return out;
}

/** Raster conventions shared by the sheet's pure measurements (independent of Canvas). */
export const MASK_ALPHA_THRESHOLD = 40;
export const COLOR_RGB_L1_THRESHOLD = 30;

export interface MirrorMetric { xorPixels: number; unionPixels: number; fraction: number }
export interface ColorChangeMetric { changedPixels: number; basePixels: number; fraction: number }
export interface OverlapMetric { intersectionPixels: number; referencePixels: number; fraction: number }

function validateRasterPair(first: Uint8ClampedArray, second: Uint8ClampedArray): void {
  if (first.length !== second.length) throw new Error('Raster buffers must have the same length');
  if (first.length === 0) throw new Error('Raster buffers are empty');
  if (first.length % 4 !== 0) throw new Error('Raster buffers must contain complete RGBA pixels');
}

function requireMask(pixels: number, name: string): void {
  if (pixels === 0) throw new Error(`${name} has an empty alpha mask (alpha > ${MASK_ALPHA_THRESHOLD})`);
}

/** Caller registers both rasters to the same anchor/phase and horizontally mirrors the left raster. */
export function mirrorMetric(alignedRight: Uint8ClampedArray, alignedMirroredLeft: Uint8ClampedArray): MirrorMetric {
  validateRasterPair(alignedRight, alignedMirroredLeft);
  let rightPixels = 0, leftPixels = 0, xorPixels = 0, unionPixels = 0;
  for (let i = 3; i < alignedRight.length; i += 4) {
    const right = alignedRight[i] > MASK_ALPHA_THRESHOLD;
    const left = alignedMirroredLeft[i] > MASK_ALPHA_THRESHOLD;
    if (right) rightPixels++;
    if (left) leftPixels++;
    if (right || left) unionPixels++;
    if (right !== left) xorPixels++;
  }
  requireMask(rightPixels, 'Right raster');
  requireMask(leftPixels, 'Mirrored left raster');
  return { xorPixels, unionPixels, fraction: xorPixels / unionPixels };
}

/** RGB differences are sampled only at opaque base pixels; variant-only area never enlarges the denominator. */
export function colorChangeMetric(base: Uint8ClampedArray, variant: Uint8ClampedArray): ColorChangeMetric {
  validateRasterPair(base, variant);
  let basePixels = 0, variantPixels = 0, changedPixels = 0;
  for (let i = 0; i < base.length; i += 4) {
    if (variant[i + 3] > MASK_ALPHA_THRESHOLD) variantPixels++;
    if (base[i + 3] <= MASK_ALPHA_THRESHOLD) continue;
    basePixels++;
    const distance = Math.abs(base[i] - variant[i])
      + Math.abs(base[i + 1] - variant[i + 1]) + Math.abs(base[i + 2] - variant[i + 2]);
    if (distance > COLOR_RGB_L1_THRESHOLD) changedPixels++;
  }
  requireMask(basePixels, 'Base raster');
  requireMask(variantPixels, 'Variant raster');
  return { changedPixels, basePixels, fraction: changedPixels / basePixels };
}

/** Intersection divided by reference area. An empty visible subject is valid; an empty reference is not. */
export function overlapMetric(subject: Uint8ClampedArray, reference: Uint8ClampedArray): OverlapMetric {
  validateRasterPair(subject, reference);
  let intersectionPixels = 0, referencePixels = 0;
  for (let i = 3; i < reference.length; i += 4) {
    if (reference[i] <= MASK_ALPHA_THRESHOLD) continue;
    referencePixels++;
    if (subject[i] > MASK_ALPHA_THRESHOLD) intersectionPixels++;
  }
  requireMask(referencePixels, 'Reference raster');
  return { intersectionPixels, referencePixels, fraction: intersectionPixels / referencePixels };
}

export function mirrorFails(fraction: number): boolean { return fraction >= 0.03; }
export function colorChangeFails(fraction: number): boolean { return fraction <= 0.30; }
export function faceOverlapFails(fraction: number): boolean { return fraction > 0.02; }
