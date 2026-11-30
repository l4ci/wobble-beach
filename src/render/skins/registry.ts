import { ITEMS, normSkinRef } from '../../data/items';
import { defaultSkinRef } from '../../config/skin';
import type { SkinRef } from '../../config/types';
import { HEAD_SHAPES } from './head-shapes';
import { EYE_STYLES } from './eyes';
import type { EyeStyle, PartFrame, Skin, SkinPart } from './types';

/** Helpers and colour constants may live beside drawings; only overlay parts enter the index. */
function isSkinPart(value: unknown): value is SkinPart {
  if (!value || typeof value !== 'object') return false;
  const part = value as Record<string, unknown>;
  return typeof part.id === 'string' && typeof part.draw === 'function' && typeof part.swatch === 'string'
    && typeof part.anchor === 'string' && ['hair', 'head-top', 'eye-line', 'mouth', 'neck', 'body'].includes(part.anchor);
}

const modules = import.meta.glob<Record<string, unknown>>('./parts/*.ts', { eager: true });
const partsById = new Map<string, SkinPart>();
for (const module of Object.values(modules)) {
  for (const part of Object.values(module).filter(isSkinPart)) {
    if (partsById.has(part.id)) throw new Error(`Duplicate skin part id: ${part.id}`);
    partsById.set(part.id, part);
  }
}

/** Drawing lookup only. Wardrobe/shop order comes from cosmetic records, never this index. */
export const PARTS: Record<string, SkinPart> = Object.fromEntries(partsById);

export const DEFAULT_SKIN_REF: SkinRef = defaultSkinRef();

/** Je Teil-Item ein vorberechnetes Teil mit Variantenfarbe; Standard-Items teilen das Basisteil. */
const ITEM_PARTS: Record<string, SkinPart> = Object.fromEntries(
  ITEMS.filter((i) => i.slot !== 'headShape' && i.slot !== 'eyes').map((i) => [
    i.id,
    i.tint ? { ...PARTS[i.part], tint: i.tint,
      draw: (ctx, f) => PARTS[i.part].draw(ctx, { ...f, tint: i.tint }),
      ...(PARTS[i.part].drawBehind ? { drawBehind: (ctx: CanvasRenderingContext2D, f: PartFrame) => PARTS[i.part].drawBehind!(ctx, { ...f, tint: i.tint }) } : {}),
    } as SkinPart : PARTS[i.part],
  ]),
);

/** Base colour of a part or eye style for its untinted swatch dot; undefined for an unknown id. */
export function partSwatch(part: string): string | undefined {
  return (PARTS[part] as SkinPart | undefined)?.swatch ?? (EYE_STYLES[part] as EyeStyle | undefined)?.swatch;
}

/** Overlay-Teil eines Items (mit Variantenfarbe); Kopfformen, Augen und unbekannte IDs haben keins. */
export function partForItem(id: string): SkinPart | undefined { return ITEM_PARTS[id]; }

const ITEM_EYES: Record<string, EyeStyle> = Object.fromEntries(
  ITEMS.filter(i => i.slot === 'eyes').map(i => [i.id, { ...EYE_STYLES[i.part], tint: i.tint }]),
);

/** Augen-Item → Augenbeschreibung; kein Overlay-Teil. */
export function eyesForItem(id: string): EyeStyle | undefined { return ITEM_EYES[id]; }

const RESOLVED = new WeakMap<SkinRef, { id: string; parts: readonly string[]; skin: Skin }>();

/** Gespeicherte Auswahl (Item-IDs) → zeichenbarer Skin. Gültigkeit entscheidet `normSkinRef` (Katalog, höchstens ein Augen-Item); jedes Katalog-Item hat eine Zeichnung (items.test.ts).
 *  Je `SkinRef`-Objekt gemerkt: derselbe Verweis liefert dasselbe Skin-Objekt (nicht verändern). Wird ein Verweis an Ort und Stelle geändert, rechnet der Aufruf neu. */
export function resolveSkin(ref: SkinRef): Skin {
  const hit = RESOLVED.get(ref);
  if (hit && hit.id === ref.id && hit.parts.length === ref.parts.length && hit.parts.every((p, i) => p === ref.parts[i])) return hit.skin;
  const { id, parts } = normSkinRef(ref);
  const skinParts = parts.filter(p => !ITEM_EYES[p]).map(p => ITEM_PARTS[p]);
  const headShape = skinParts.find(p => p.headShape)?.headShape ?? HEAD_SHAPES[id];
  const eyes = parts.find(p => ITEM_EYES[p]); // normSkinRef lässt höchstens ein Augen-Item zu
  const skin: Skin = { id: headShape.id, headShape, parts: skinParts,
    ...(eyes ? { eyes: ITEM_EYES[eyes] } : {}) };
  RESOLVED.set(ref, { id: ref.id, parts: [...ref.parts], skin });
  return skin;
}
