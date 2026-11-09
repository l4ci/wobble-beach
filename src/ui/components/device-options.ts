import { DEV_LABEL } from '../labels';
import type { Device } from '../../config/types';
import type { DevicePorts, SessionView, UiContext } from '../context';
import type { ChipOption } from './chips';
import { t } from '../../i18n';
import { canAssignInput } from '../../profile/player-slots';

/** Die Zeiger-Chips „Touch“ und (wo der Sensor existiert) „Neigung“. */
export function touchOptions(ctx: Pick<UiContext, 'hasCoarse' | 'hasTilt'>, withTilt = true): ChipOption<Device>[] {
  const o: ChipOption<Device>[] = [];
  if (ctx.hasCoarse) o.push({ value: 'touch', label: t('screens.device.touch') });
  if (ctx.hasTilt && withTilt) o.push({ value: 'tilt', label: t('screens.device.tilt') });
  return o;
}

/** Profil-Geräteauswahl: Desktop-Geräte nur mit Maus/Tastatur, Touch/Neigung nur wo vorhanden (Handys haben keinen feinen Zeiger). */
export function profileDeviceOptions(ctx: Pick<UiContext, 'hasFine' | 'hasCoarse' | 'hasTilt'> & Partial<Pick<UiContext, 'hasGamepadApi' | 'deviceEnv'>>, selected: Device | null = null): ChipOption<Device>[] {
  const o: ChipOption<Device>[] = [];
  if (ctx.hasFine) o.push({ value: 'mouse', label: t('screens.device.mouse') }, { value: 'wasd', label: '⌨ WASD' }, { value: 'arrows', label: '⌨ ← ↑ →' });
  if (ctx.hasGamepadApi !== false) o.push(gamepadOption(ctx.deviceEnv?.().gamepads ?? 1, selected === 'gamepad'));
  return [...o, ...touchOptions(ctx)];
}
/** The gamepad is listed wherever the browser supports it; it stays disabled (with a visible hint) until a pad is connected. A selected pad stays selectable. */
export function gamepadOption(connected: number, selected: boolean): ChipOption<Device> {
  const label = t('screens.device.gamepad');
  if (connected > 0) return { value: 'gamepad', label };
  return { value: 'gamepad', label: `${label} ${t('screens.device.gamepad.missing')}`, title: t('screens.device.gamepad.hint'), disabled: !selected };
}
/** Gibt es auf diesem Gerät überhaupt eine Wahl (Maus/Tastatur oder Touch+Neigung)? */
export function hasDeviceChoice(ctx: Pick<UiContext, 'hasFine' | 'hasTilt'>): boolean { return ctx.hasFine || ctx.hasTilt; }

/** Wählt der Spieler „Neigung“, wird die iOS-Berechtigung im selben Klick angefragt (Nutzergeste nötig). */
export function onDevicePick(ctx: Pick<UiContext, 'actions'>, set: (v: Device) => void): (v: Device) => void {
  return v => { if (v === 'tilt') ctx.actions.requestTilt(); set(v); };
}

export function deviceOptions(ctx: DevicePorts & { session: Pick<SessionView, 'devs' | 'mode'> }, _i: number): ChipOption<Device>[] {
  const opts: ChipOption<Device>[] = [];

  if (ctx.hasFine) { opts.push({ value: 'mouse', label: t('screens.device.mouse') }); opts.push({ value: 'wasd', label: '⌨ WASD' }); opts.push({ value: 'arrows', label: '⌨ ← ↑ →' }); }
  if (ctx.hasGamepadApi !== false) opts.push(gamepadOption(ctx.deviceEnv().gamepads, ctx.session.devs[_i] === 'gamepad'));
  opts.push(...touchOptions(ctx, ctx.session.mode !== '2p'));
  const selected = ctx.session.devs[_i];
  if (selected !== 'auto' && !opts.some(o => o.value === selected)) opts.push({ value: selected, label: DEV_LABEL[selected], disabled: true });
  if (ctx.session.mode === '2p') {
    const env = { ...ctx, gamepads: ctx.deviceEnv().gamepads, localCoop: true };
    for (const option of opts) option.disabled = !canAssignInput(option.value, ctx.session.devs[1 - _i], env);
  }
  return opts;
}
