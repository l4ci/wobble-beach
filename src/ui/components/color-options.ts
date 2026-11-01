import type { ColorName } from '../../data/colors';
import type { UiContext } from '../context';
import { COLORS, COLOR_NAMES } from '../../data/colors';
import type { ChipOption } from './chips';

export function colorOptions(_ctx: UiContext, otherChoice: string | null): ChipOption<ColorName | 'random'>[] {
  const o: ChipOption<ColorName | 'random'>[] = COLOR_NAMES.map(k => ({ value: k, label: '', title: k, color: COLORS[k][0], disabled: k === otherChoice }));
  o.unshift({ value: 'random', label: 'Zufall', cls: 'rnd' });
  return o;
}
