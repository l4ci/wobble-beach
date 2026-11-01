import type { SkinRef } from '../../storage/types';
import { HEAD_SHAPES } from './head-shapes';
import type { Skin, SkinPart } from './types';

/** Teile-Katalog; erste Teile kommen mit Task 7. */
export const PARTS: Record<string, SkinPart> = {};

export const DEFAULT_SKIN_REF: SkinRef = { id: 'bumps', parts: [] };

/** Gespeicherte Auswahl → zeichenbarer Skin. Unbekannte Kopfform → bumps, unbekannte Teile fallen weg. */
export function resolveSkin(ref: SkinRef): Skin {
  const headShape = HEAD_SHAPES[ref.id] ?? HEAD_SHAPES.bumps;
  const parts = ref.parts.filter((id) => id in PARTS).map((id) => PARTS[id]);
  return { id: headShape.id, headShape, parts };
}
