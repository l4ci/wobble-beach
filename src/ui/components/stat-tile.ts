import { esc } from '../dom';
import { statIcon, type StatIconId } from './stat-icons';

/** Break the long German compound at a syllable on narrow tiles (`.sl` hyphenates manually). */
const softHyphen = (label: string): string => label.replace('Schmetterb\u00E4lle', 'Schmetter\u00ADb\u00E4lle');

/**
 * One statistics tile: the icon chip, the value (shrinking with its length) and the label. `stat` is its `data-stat` name.
 * Shared by the statistics screen and the profile card (#2325).
 */
export function statTile(cls: string, stat: string, iconId: StatIconId, value: string, label: string): string {
  return `<div class="${cls}" data-stat="${stat}"><span class="si">${statIcon(iconId)}</span><div class="sv"><b style="--n:${value.length}">${esc(value)}</b><span class="sl">${softHyphen(label)}</span></div></div>`;
}
