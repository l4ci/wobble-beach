import { defaultSkinRef } from '../../storage/skin';
import type { SkinRef } from '../../storage/types';
import { HEAD_SHAPES } from './head-shapes';
import { cap } from './parts/cap';
import { headband } from './parts/headband';
import { lei } from './parts/lei';
import { sunglasses } from './parts/sunglasses';
import type { Skin, SkinPart } from './types';

/** Teile-Katalog nach id. */
export const PARTS: Record<string, SkinPart> = { sunglasses, cap, headband, lei };

export const DEFAULT_SKIN_REF: SkinRef = defaultSkinRef();

/** Gespeicherte Auswahl → zeichenbarer Skin. Unbekannte Kopfform → bumps, unbekannte Teile fallen weg. */
export function resolveSkin(ref: SkinRef): Skin {
  const headShape = HEAD_SHAPES[ref.id] ?? HEAD_SHAPES.bumps;
  const parts = ref.parts.filter((id) => id in PARTS).map((id) => PARTS[id]);
  return { id: headShape.id, headShape, parts };
}
