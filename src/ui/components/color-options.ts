import type { UiContext } from '../context';
import { COLORS } from '../../data/colors';
import type { ChipOption } from './chips';

export function colorOptions(_ctx: UiContext, otherChoice: string | null): ChipOption[] {
  const o: ChipOption[] = Object.keys(COLORS).map(k => ({ value: k, label: '', title: k, color: (COLORS as any)[k][0], disabled: k === otherChoice }));
  o.unshift({ value: 'random', label: 'Zufall', cls: 'rnd' });
  return o;
}
