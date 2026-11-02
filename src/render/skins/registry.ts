import { ITEMS } from '../../data/items';
import { defaultSkinRef } from '../../storage/skin';
import type { SkinRef } from '../../storage/types';
import { HEAD_SHAPES } from './head-shapes';
import { bikehelmet } from './parts/bikehelmet';
import { cap } from './parts/cap';
import { crown } from './parts/crown';
import { bun, curls, longhair, mohawk, shorthair, sidepart } from './parts/hair';
import { headband } from './parts/headband';
import { lei } from './parts/lei';
import { leatherbelt } from './parts/leatherbelt';
import { chevron, fumanchu, handlebar, pencil, walrus } from './parts/mustache';
import { napoleon } from './parts/napoleon';
import { pirate } from './parts/pirate';
import { piratebelt } from './parts/piratebelt';
import { soldierhelmet } from './parts/soldierhelmet';
import { sunglasses } from './parts/sunglasses';
import { wizard } from './parts/wizard';
import type { Skin, SkinPart } from './types';

/** Teile-Katalog nach id. */
export const PARTS: Record<string, SkinPart> = {
  sunglasses, cap, headband, lei, napoleon, crown, pirate, bikehelmet, soldierhelmet, wizard,
  piratebelt, leatherbelt,
  shorthair, sidepart, curls, mohawk, longhair, bun,
  walrus, handlebar, pencil, chevron, fumanchu,
};

export const DEFAULT_SKIN_REF: SkinRef = defaultSkinRef();

/** Je Teil-Item ein vorberechnetes Teil mit Variantenfarbe; Standard-Items teilen das Basisteil. */
const ITEM_PARTS: Record<string, SkinPart> = Object.fromEntries(
  ITEMS.filter((i) => i.slot !== 'headShape' && i.part in PARTS).map((i) => [
    i.id,
    i.tint ? { ...PARTS[i.part], tint: i.tint, draw: (ctx, f) => PARTS[i.part].draw(ctx, { ...f, tint: i.tint }) } as SkinPart : PARTS[i.part],
  ]),
);

/** Zeichenbares Teil eines Items (mit Variantenfarbe); Kopfformen und unbekannte IDs haben keins. */
export function partForItem(id: string): SkinPart | undefined { return ITEM_PARTS[id]; }

/** Gespeicherte Auswahl (Item-IDs) → zeichenbarer Skin. Unbekannte Kopfform → bumps, unbekannte Items fallen weg. */
export function resolveSkin(ref: SkinRef): Skin {
  const headShape = HEAD_SHAPES[ref.id] ?? HEAD_SHAPES.bumps;
  const parts = ref.parts.filter((id) => id in ITEM_PARTS).map((id) => ITEM_PARTS[id]);
  return { id: headShape.id, headShape, parts };
}
