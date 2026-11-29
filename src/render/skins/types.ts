import type { Palette } from '../../data/colors';
import type { Tint } from '../../data/items';
import type { FaceKind } from './face';

export type Anchor = 'hair' | 'head-top' | 'eye-line' | 'mouth' | 'neck' | 'body';

export interface PartFrame { x: number; y: number; scale: number; rot: number; palette: Palette; gaze: number;
  /** Blickrichtung der Spielerseite: +1 nach rechts (Seite 0), −1 nach links (Seite 1); gerichtete Teile spiegeln sich daran. */
  facing: 1 | -1;
  /** Front eye centre in directed eye-line coordinates (+x faces forward), for fitted eyewear. */
  frontEye?: { x: number; y: number };
  /** Aktueller Gesichtsausdruck; nur Mund-Teile lesen ihn (fehlt er, gilt neutral). */
  expression?: FaceKind;
  /** Variantenfarbe eines Items; fehlt sie, zeichnet das Teil seine Standardfarben. */
  tint?: Tint;
  /** Render-only body axes, including shrink; parts opt in via the body transform helper. */
  bodyScale?: { x: number; y: number };
  /** Left/right silhouette anchors at a tilted garment-local waist/belly height.
   * Results are shared within a frame. Unsupported/nonfinite heights throw RangeError. */
  bodyEdgesAt?: (localY: number) => { readonly left: number; readonly right: number } }

export interface SkinPart {
  id: string;
  /** Variantenfarbe; wird beim Zeichnen als `PartFrame.tint` weitergereicht. */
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
  draw(ctx: CanvasRenderingContext2D, f: PartFrame): void;
}

export interface HeadShape {
  id: string;
  /** Hängt den Kopfbogen (π+0.25 bis 2π−0.25) an den offenen Pfad an; kein beginPath. */
  arc(ctx: CanvasRenderingContext2D, ux: number, uy: number, r: number): void;
}

/** Augenersatz im Gesichtspfad, kein Overlay und kein zusätzlicher Anker. */
export interface EyeStyle {
  id: string;
  tint?: Tint;
  /** Colour of the dot that stands for the untinted part in wardrobe and shop swatches: its main fill (#1674). */
  swatch: string;
  /** Ein einziges Auge in der Gesichtsmitte (x = 0) statt eines Paars bei ±EYE_X; `draw` bekommt dann side = 1. */
  single?: boolean;
  /** Lokale Koordinaten eines Auges; Blickversatz wie beim Standardgesicht. */
  draw(ctx: CanvasRenderingContext2D, kind: FaceKind, side: number, gx: number, gy: number, f: PartFrame): void;
}

export interface Skin { id: string; headShape: HeadShape; parts: SkinPart[]; eyes?: EyeStyle }
