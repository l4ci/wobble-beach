import type { ColorName } from '../../data/colors';
import { COLORS, colorLabel } from '../../data/colors';
import type { ChipOption } from './chips';
import { t } from '../../i18n';

export function colorOptions(pool: readonly ColorName[], otherChoice: string | null): ChipOption<ColorName | 'random'>[] {
  const o: ChipOption<ColorName | 'random'>[] = pool.map(k => ({ value: k, label: '', title: colorLabel(k), color: COLORS[k][0], disabled: k === otherChoice }));
  o.unshift({ value: 'random', label: t('screens.common.random'), cls: 'rnd' });
  return o;
}
