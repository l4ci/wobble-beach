import type { Device } from '../../storage/types';
import type { UiContext } from '../context';
import type { ChipOption } from './chips';

export function deviceOptions(ctx: UiContext, _i: number): ChipOption<Device>[] {
  const two = ctx.session.twoHumans(), opts: ChipOption<Device>[] = [];
  if (!two) opts.push({ value: 'auto', label: '✱ Alle Geräte' });
  if (ctx.hasFine) { opts.push({ value: 'mouse', label: '🖱 Maus' }); opts.push({ value: 'wasd', label: '⌨ WASD' }); opts.push({ value: 'arrows', label: '⌨ ← ↑ →' }); }
  if (ctx.hasCoarse) opts.push({ value: 'touch', label: '👆 Touch' });
  return opts;
}
