import type { Device } from '../config/types';
import { availableInputs, INPUT_ORDER } from '../profile/input-selection';
import type { UiContext } from './context';
import type { ChipOption } from './components/chips';
import { profileDeviceOptions } from './components/device-options';

type Capabilities = Pick<UiContext, 'hasFine' | 'hasCoarse' | 'hasTilt'> & { hasGamepadApi?: boolean };

/** Concrete tournament assignments; keep an unavailable current choice visible until the player corrects it. */
export function devListTour(ctx: Capabilities, selected?: Device): Device[] {
  const available = availableInputs(ctx);
  return INPUT_ORDER.filter(device => available.includes(device) || device === selected);
}

/** Tournament chips: the gamepad is listed but disabled while none is connected (unless it is the current choice). */
export function tourDeviceOptions(ctx: Capabilities & Pick<UiContext, 'deviceEnv'>, selected?: Device): ChipOption<Device>[] {
  return profileDeviceOptions(ctx, selected);
}

export function tourDeviceChoices(ctx: Capabilities, selected?: Device): Device[] {
  return devListTour(ctx, selected);
}
