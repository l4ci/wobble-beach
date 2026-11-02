import type { ColorName } from '../../data/colors';
import type { UiContext } from '../context';
import { COLORS, COLOR_NAMES, colorLabel } from '../../data/colors';
import type { ChipOption } from './chips';
import { t } from '../../i18n';

export function colorOptions(_ctx: UiContext, otherChoice: string | null): ChipOption<ColorName | 'random'>[] {
  const o: ChipOption<ColorName | 'random'>[] = COLOR_NAMES.map(k => ({ value: k, label: '', title: colorLabel(k), color: COLORS[k][0], disabled: k === otherChoice }));
  o.unshift({ value: 'random', label: t('screens.common.random'), cls: 'rnd' });
  return o;
}
