import type { Device } from '../../storage/types';
import type { UiContext } from '../context';
import type { ChipOption } from './chips';

/** Die Zeiger-Chips „Touch“ und (wo der Sensor existiert) „Neigung“. */
export function touchOptions(ctx: Pick<UiContext, 'hasCoarse' | 'hasTilt'>, withTilt = true): ChipOption<Device>[] {
  const o: ChipOption<Device>[] = [];
  if (ctx.hasCoarse) o.push({ value: 'touch', label: '👆 Touch' });
  if (ctx.hasTilt && withTilt) o.push({ value: 'tilt', label: '📐 Neigung' });
  return o;
}

/** Profil-Geräteauswahl: Desktop-Geräte nur mit Maus/Tastatur, Touch/Neigung nur wo vorhanden (Handys haben keinen feinen Zeiger). */
export function profileDeviceOptions(ctx: Pick<UiContext, 'hasFine' | 'hasCoarse' | 'hasTilt'>): ChipOption<Device>[] {
  const o: ChipOption<Device>[] = [{ value: 'auto', label: '✱ Alle Geräte' }];
  if (ctx.hasFine) o.push({ value: 'mouse', label: '🖱 Maus' }, { value: 'wasd', label: '⌨ WASD' }, { value: 'arrows', label: '⌨ ← ↑ →' });
  return [...o, ...touchOptions(ctx)];
}
/** Gibt es auf diesem Gerät überhaupt eine Wahl (Maus/Tastatur oder Touch+Neigung)? */
export function hasDeviceChoice(ctx: Pick<UiContext, 'hasFine' | 'hasTilt'>): boolean { return ctx.hasFine || ctx.hasTilt; }

/** Wählt der Spieler „Neigung“, wird die iOS-Berechtigung im selben Klick angefragt (Nutzergeste nötig). */
export function onDevicePick(ctx: Pick<UiContext, 'actions'>, set: (v: Device) => void): (v: Device) => void {
  return v => { if (v === 'tilt') ctx.actions.requestTilt(); set(v); };
}

export function deviceOptions(ctx: UiContext, _i: number): ChipOption<Device>[] {
  const two = ctx.query.twoHumans(), opts: ChipOption<Device>[] = [];
  if (!two) opts.push({ value: 'auto', label: '✱ Alle Geräte' });
  if (ctx.hasFine) { opts.push({ value: 'mouse', label: '🖱 Maus' }); opts.push({ value: 'wasd', label: '⌨ WASD' }); opts.push({ value: 'arrows', label: '⌨ ← ↑ →' }); }
  opts.push(...touchOptions(ctx, ctx.session.mode !== '2p'));
  return opts;
}
