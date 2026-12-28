import type { Palette } from '../../data/colors';
import type { Tint } from '../../data/items';
import type { FaceKind } from './face';

export type Anchor = 'hair' | 'head-top' | 'eye-line' | 'mouth' | 'neck' | 'body';

export interface PartFrame { x: number; y: number; scale: number; rot: number; palette: Palette; gaze: number;
  /** Facing of the player side: +1 right (side 0), −1 left (side 1); directed parts mirror on it. */
  facing: 1 | -1;
  /** Front eye centre in directed eye-line coordinates (+x faces forward), for fitted eyewear. */
  frontEye?: { x: number; y: number };
  /** Current facial expression; only mouth parts read it (neutral when missing). */
  expression?: FaceKind;
  /** Variant colour of an item; when missing, the part draws its default colours. */
  tint?: Tint;
  /** Render-only body axes, including shrink; parts opt in via the body transform helper. */
  bodyScale?: { x: number; y: number };
  /** Left/right silhouette anchors at a tilted garment-local waist/belly height.
   * Results are shared within a frame. Unsupported/nonfinite heights throw RangeError. */
  bodyEdgesAt?: (localY: number) => { readonly left: number; readonly right: number };
  /** Blended world angles of the character's loose-piece spring (#2302): `a` base joint, `b` tip. Only match drawing sets it; without it parts draw at rest. */
  swing?: { a: number; b: number } }

export interface SkinPart {
  id: string;
  /** Variant colour; passed on as `PartFrame.tint` when drawing. */
  tint?: Tint;
  /** Colour of the dot that stands for the untinted part in wardrobe and shop swatches: its main fill (#1674). */
  swatch: string;
  anchor: Anchor;
  /** Render underlay for sparse hair; the stored head selection is unchanged. */
  headShape?: HeadShape;
  /** Optional artwork behind the body fill, after the shadow. */
  drawBehind?(ctx: CanvasRenderingContext2D, f: PartFrame): void;
  /** Surface-fitted clothing or facial hair; clip at the actual deformed silhouette. */
  clipToBody?: boolean;
  /** Limbs of a `clipToBody` part, drawn right after `draw` without the clip: they lie on the suit and end outside the body (#2969). */
  drawOver?(ctx: CanvasRenderingContext2D, f: PartFrame): void;
  /** Strength of the loose piece's swing (1 = medium); set only on parts that bend with `swingPath()` or `bend()` (#2302). */
  swing?: number;
  /** How a mouth part combines with the expression mouth (face.ts); without it the mouth stays unchanged. */
  mouth?: MouthCombo;
  draw(ctx: CanvasRenderingContext2D, f: PartFrame): void;
}

/**
 * Combination of a mouth part with the expression mouth, so nothing is doubled or stacked:
 * `hidden` drops the mouth (the part draws its own), `closed` keeps it closed (neutral, lost stays lost),
 * `noTongue` drops the cheer tongue, `noTeeth` drops the smash teeth and widens the jump mouth.
 */
export type MouthCombo = 'hidden' | 'closed' | 'noTongue' | 'noTeeth';

export interface HeadShape {
  id: string;
  /** Appends the head arc (π+0.25 to 2π−0.25) to the open path; no beginPath. */
  arc(ctx: CanvasRenderingContext2D, ux: number, uy: number, r: number): void;
}

/** Eye replacement in the face path; no overlay and no extra anchor. */
export interface EyeStyle {
  id: string;
  tint?: Tint;
  /** Colour of the dot that stands for the untinted part in wardrobe and shop swatches: its main fill (#1674). */
  swatch: string;
  /** A single eye at the face centre (x = 0) instead of a pair at ±EYE_X; `draw` then gets side = 1. */
  single?: boolean;
  /** Local coordinates of one eye; gaze offset as in the default face. */
  draw(ctx: CanvasRenderingContext2D, kind: FaceKind, side: number, gx: number, gy: number, f: PartFrame): void;
}

export interface Skin { id: string; headShape: HeadShape; parts: SkinPart[]; eyes?: EyeStyle }
