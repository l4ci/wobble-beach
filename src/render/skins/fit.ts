import type { Anchor } from './types';

/** Axis-aligned box in anchor coordinates (px at scale 1, rot 0; origin = anchor point). */
export interface Box { x0: number; y0: number; x1: number; y1: number }

/**
 * Slot frame per anchor: the space a part may draw in (anchor px at scale 1, both facings).
 * Rows are the envelopes of the existing parts plus 1–2 px margin; widening one is a design decision,
 * not a way to wave an oversized part through.
 */
export const SLOT_FRAMES: Record<Anchor, Box> = {
  hair: { x0: -34, y0: -12, x1: 34, y1: 38 },
  'head-top': { x0: -48, y0: -42, x1: 48, y1: 18 },
  'eye-line': { x0: -24, y0: -10, x1: 24, y1: 8 },
  mouth: { x0: -18, y0: -8, x1: 18, y1: 14 },
  // Body centre at y −42: the frame reaches the foot point (local y 42) plus outline margin.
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
  // #2806: the tie hangs to the belly and the stethoscope carries its disc in front, both below the shared neck envelope.
  necktie: { x0: -30, y0: -6, x1: 30, y1: 33 },
  stethoscope: { x0: -30, y0: -6, x1: 30, y1: 26 },
  // #2807: both helmets enclose the face, down to the neck below the mouth.
  divinghelmet: { x0: -40, y0: -42, x1: 40, y1: 54 },
  knighthelmet: { x0: -40, y0: -42, x1: 40, y1: 54 },
  // #2924: the same envelope for two more helmets that enclose the head.
  glasshelmet: { x0: -40, y0: -42, x1: 40, y1: 54 },
  jethelmet: { x0: -40, y0: -42, x1: 40, y1: 54 },
  // #2924: the long wizard beard hangs to the belly, narrower than the Santa beard.
  wizardbeard: { x0: -22, y0: -8, x1: 22, y1: 44 },
  // #2924: inside the shared head frame, but tall. An own envelope makes the wardrobe tile show the horns, the antenna balls and the two hats whole.
  dragonhood: { x0: -42, y0: -38, x1: 42, y1: 18 },
  alienantennae: { x0: -37, y0: -36, x1: 37, y1: 6 },
  tuliphat: { x0: -34, y0: -42, x1: 34, y1: 16 },
  parasolhat: { x0: -48, y0: -42, x1: 48, y1: 10 },
  acornhat: { x0: -37, y0: -42, x1: 37, y1: 16 },
  farmerhat: { x0: -48, y0: -29, x1: 48, y1: 15 },
  hardhat: { x0: -44, y0: -29, x1: 44, y1: 16 },
  // #2947: the cloth mask is tied at the back of the head; the two animal masks reach the cheeks; the squad helmet encloses the face, its neckerchief is tied at the back, the coat tails end beside the body; the foam beard frames the cheeks and the chin; the feelers and the sheriff hat show whole in the tile.
  eyemask: { x0: -43, y0: -13, x1: 43, y1: 10 },
  owlmask: { x0: -36, y0: -19, x1: 36, y1: 38 },
  badgermask: { x0: -36, y0: -14, x1: 36, y1: 39 },
  beetlegoggles: { x0: -37, y0: -35, x1: 37, y1: 17 },
  squadhelmet: { x0: -38, y0: -24, x1: 38, y1: 50 },
  sheriffhat: { x0: -45, y0: -28, x1: 45, y1: 14 },
  sheriffcoat: { x0: -48, y0: -16, x1: 48, y1: 46 },
  foambeard: { x0: -25, y0: -8, x1: 25, y1: 31 },
  // #2924: helmet, head guard and mask enclose the face, the band has long ends
  racinghelmet: { x0: -42, y0: -21, x1: 42, y1: 54 },
  headguard: { x0: -33, y0: -14, x1: 33, y1: 42 },
  karateband: { x0: -42, y0: -2, x1: 42, y1: 33 },
  wrestlermask: { x0: -33, y0: -12, x1: 33, y1: 43 },
  // the bone sits on a tuft, the beard hangs to the chest, mask and pearls hang below the mouth, the veil reaches the shoulders
  bonehair: { x0: -35, y0: -31, x1: 35, y1: 26 },
  cavebeard: { x0: -31, y0: -13, x1: 31, y1: 39 },
  sleepmask: { x0: -31, y0: -1, x1: 31, y1: 23 },
  pearlnecklace: { x0: -31, y0: 0, x1: 31, y1: 20 },
  beekeeperhat: { x0: -45, y0: -20, x1: 45, y1: 48 },
  squadscarf: { x0: -42, y0: -6, x1: 42, y1: 15 },
};
/** Issue that asked for each own envelope; the contact sheet names it. */
export const PART_FRAME_ISSUE: Readonly<Record<string, string>> = { santabeard: '#1067', lionmane: '#1273', earmuffs: '#1273', freckles: '#1591', necktie: '#2806', stethoscope: '#2806', divinghelmet: '#2807', knighthelmet: '#2807', glasshelmet: '#2924', jethelmet: '#2924', wizardbeard: '#2924', dragonhood: '#2924', alienantennae: '#2924', farmerhat: '#2924', hardhat: '#2924', eyemask: '#2947', owlmask: '#2947', badgermask: '#2947', beetlegoggles: '#2947', squadhelmet: '#2947', sheriffhat: '#2947', sheriffcoat: '#2947', foambeard: '#2947', racinghelmet: '#2924', headguard: '#2924', karateband: '#2924', wrestlermask: '#2924', bonehair: '#2924', cavebeard: '#2924', sleepmask: '#2924', pearlnecklace: '#2924', beekeeperhat: '#2924', squadscarf: '#2947' };
export const fitFrameFor = (part: string, anchor: Anchor): Box => PART_FRAMES[part] ?? SLOT_FRAMES[anchor];

/** Readable messages when `drawn` leaves the frame; empty = fits. `drawn === null`: part draws nothing. */
export function fitViolations(drawn: Box | null, frame: Box, tol = 1, part?: string): string[] {
  if (!drawn) return ['Part draws nothing (empty area at the anchor)'];
  const out: string[] = [];
  const over = (side: string, px: number) => { if (px > tol) out.push(`extends ${Math.round(px * 10) / 10} px past the slot frame ${side}`); };
  over('left', frame.x0 - drawn.x0); over('right', drawn.x1 - frame.x1);
  // #1573 decision 7199356119 (2026-11-26): aviatorcap may sit at +3.
  // Only its canonical head frame gets 1 extra bottom px; preview crops stay unchanged.
  const bottomAllowance = part === 'aviatorcap' && frame === SLOT_FRAMES['head-top'] ? 1 : 0;
  over('top', frame.y0 - drawn.y0); over('bottom', drawn.y1 - frame.y1 - bottomAllowance);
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
