import { icon } from './icon';
import { registry } from '../../render/icons/stat-registry';
import type { StatIconId } from '../../render/icons/stat-registry';
export { STAT_ICON_PATHS } from '../../render/icons/stat-registry';
export type { StatIconId } from '../../render/icons/stat-registry';

/** Decorative SVG (`aria-hidden`); the label beside it names the value. Size and colour come from CSS (`.stat-icon`). */
export function statIcon(id: StatIconId): string {
  return icon(`stat:${id}`, registry, { inheritStyle: true });
}
