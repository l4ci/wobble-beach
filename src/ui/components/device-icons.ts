import type { Device } from '../../config/types';
import { escapeHtml } from '@wobble/shared/text';
import { registry } from '../../render/icons/device-registry';
import type { ChipOption } from './chips';
import { icon } from './icon';

/** Device identity is shared by every picker; the text remains the accessible name. */
export function deviceIcon(device: Device): NonNullable<ChipOption<Device>['icon']> | undefined {
  if (device === 'auto') return undefined;
  return { id: `device:${device === 'wasd' || device === 'arrows' ? 'keyboard' : device}`, registry };
}

/** Static legends keep their localized text in a separate span for applyI18n. */
export function deviceLabel(device: Device, label: string): string {
  const drawing = deviceIcon(device);
  return `${drawing ? `<span class="inline-icon">${icon(drawing.id, drawing.registry)}</span> ` : ''}${escapeHtml(label)}`;
}
