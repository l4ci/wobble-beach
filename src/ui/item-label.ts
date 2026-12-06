import { ballById } from '../data/balls';
import { colorOfItem } from '../data/items';
import { colorLabel } from '../data/colors';
import { t, type TextKey } from '../i18n';
import { ballKey, itemPartKey, variantKey } from './text-keys';

/** Translated text for the key if it exists (else the raw value: unknown parts/variants show their id). */
function known(key: TextKey, fallback: string): string { const v = t(key); return v === key ? fallback : v; }
const partName = (part: string): string => known(itemPartKey(part), part);
export const variantName = (v: string): string => known(variantKey(v), v);

/** Display name of an item ("Cap", "Cap (Red)"). */
export function itemLabel(id: string): string {
  const ball = ballById(id);
  if (ball) return t(ballKey(ball.id));
  const color = colorOfItem(id);
  if (color) return colorLabel(color);
  const [part, variant] = id.split(':');
  const base = partName(part), v = variant ? variantName(variant) : null;
  return v ? `${base} (${v})` : base;
}
