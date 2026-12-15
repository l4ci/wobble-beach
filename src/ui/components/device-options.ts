import { deviceIcon } from './device-icons';
import { DEV_LABEL } from '../labels';
import type { Device } from '../../config/types';
import type { DevicePorts, SessionView, UiContext } from '../context';
import type { ChipOption } from './chips';
import { t } from '../../i18n';
import { canAssignInput } from '../../profile/player-slots';
import { availableInputs, INPUT_ORDER } from '../../profile/input-selection';

/** Shared device chips: supported inputs plus a disabled unavailable saved choice, in canonical order. */
export function profileDeviceOptions(ctx: Pick<UiContext, 'hasFine' | 'hasCoarse' | 'hasTilt'> & Partial<Pick<UiContext, 'hasGamepadApi' | 'deviceEnv'>>, selected: Device | null = null): ChipOption<Device>[] {
  const available = availableInputs(ctx);
  return INPUT_ORDER.filter(device => available.includes(device) || device === selected).map((device): ChipOption<Device> => {
    const option: ChipOption<Device> = device === 'gamepad' ? gamepadOption(ctx.deviceEnv?.().gamepads ?? 1, selected === 'gamepad')
      : { value: device, icon: deviceIcon(device), label: DEV_LABEL[device] };
    if (!available.includes(device)) option.disabled = true;
    return option;
  });
}
/** The gamepad is listed wherever the browser supports it; it stays disabled until a pad is connected and explains itself on click. A selected pad stays selectable. */
export function gamepadOption(connected: number, selected: boolean): ChipOption<Device> {
  const label = t('screens.device.gamepad');
  if (connected > 0) return { value: 'gamepad', icon: deviceIcon('gamepad'), label };
  return { value: 'gamepad', icon: deviceIcon('gamepad'), label, tip: t('screens.device.gamepad.hint'), disabled: !selected };
}

/** Two people at one device (local co-op, every tournament match) share no sensor: Tilt is offered only as a saved, disabled choice. */
export function localCoopDeviceOptions(ctx: Parameters<typeof profileDeviceOptions>[0], selected: Device | null = null): ChipOption<Device>[] {
  return profileDeviceOptions({ ...ctx, hasTilt: false }, selected);
}

export function deviceOptions(ctx: DevicePorts & { session: Pick<SessionView, 'devs' | 'mode'> }, _i: number): ChipOption<Device>[] {
  const shared = ctx.session.mode === '2p' || ctx.session.mode === 'tournament';
  const opts = (shared ? localCoopDeviceOptions : profileDeviceOptions)(ctx, ctx.session.devs[_i]);
  if (ctx.session.mode === '2p') {
    const env = { ...ctx, gamepads: ctx.deviceEnv().gamepads, localCoop: true };
    for (const option of opts) option.disabled = !canAssignInput(option.value, ctx.session.devs[1 - _i], env);
  }
  return opts;
}
