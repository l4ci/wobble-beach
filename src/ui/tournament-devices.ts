import type { Device } from '../config/types';
import { availableInputs, INPUT_ORDER } from '../profile/input-selection';
import type { UiContext } from './context';

type Capabilities = Pick<UiContext, 'hasFine' | 'hasCoarse' | 'hasTilt'>;

/** Concrete tournament assignments; keep an unavailable current choice visible until the player corrects it. */
export function devListTour(ctx: Capabilities, selected?: Device): Device[] {
  const available = availableInputs(ctx);
  return INPUT_ORDER.filter(device => available.includes(device) || device === selected);
}

export function tourDeviceChoices(ctx: Capabilities, selected?: Device): Device[] {
  return devListTour(ctx, selected);
}
