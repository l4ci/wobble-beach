import { ballById } from '../data/balls';
import { colorOfItem } from '../data/items';
import { colorLabel } from '../data/colors';
import { t, textKey } from '../i18n';

/** Übersetzter Text zum Schlüssel, falls es ihn gibt (sonst der Rohwert: unbekannte Teile/Varianten zeigen ihre ID). */
function known(key: string, fallback: string): string { const v = t(textKey(key)); return v === key ? fallback : v; }
const partName = (part: string): string => known(`screens.item.${part}`, part);
export const variantName = (v: string): string => known(`screens.variant.${v}`, v);

/** Anzeigename eines Items ("Kappe", "Kappe (Rot)"). */
export function itemLabel(id: string): string {
  const ball = ballById(id);
  if (ball) return t(textKey(`ball.${ball.style}`));
  const color = colorOfItem(id);
  if (color) return colorLabel(color);
  const [part, variant] = id.split(':');
  const base = partName(part), v = variant ? variantName(variant) : null;
  return v ? `${base} (${v})` : base;
}
