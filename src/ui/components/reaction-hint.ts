import type { InputDevice } from '../../profile/input-selection';
import type { Bindings } from '../../config/bindings';
import { buttonLabel, keyLabel } from '../../config/binding-labels';
import { escapeHtml } from '@wobble/shared/text';
import { t } from '../../i18n';
import { icon } from './icon';
import { registry as marks } from '../../render/icons/mark-registry';

/** The touch opener's drawing, named like the button, so the hint points at what the player sees (#1107). */
export const reactionButtonIcon = (label?: string): string =>
  `<span class="inline-icon" data-icon="achievement:bubble"${label ? '' : ' aria-hidden="true"'}>${icon('achievement:bubble', marks, { label })}</span>`;

/** One sentence of markup: how this input method opens, aims and sends a reaction. Tilt plays on the touch button, shown as its drawing. */
export function reactionHint(device: InputDevice, bindings: Readonly<Bindings>): string {
  switch (device) {
    case 'mouse': return escapeHtml(t('screens.settings.reactions.mouse'));
    case 'wasd': return escapeHtml(t('screens.settings.reactions.wasd', { key: keyLabel(bindings.wasd.trigger!) }));
    case 'arrows': return escapeHtml(t('screens.settings.reactions.arrows', { key: keyLabel(bindings.arrows.trigger!) }));
    case 'gamepad': return escapeHtml(t('screens.settings.reactions.gamepad', { key: buttonLabel(bindings.pad.trigger!) }));
    case 'touch': case 'tilt': return escapeHtml(t('screens.settings.reactions.touch')).replace('{icon}', reactionButtonIcon(t('reaction.button')));
  }
}

/** Fills `host` with the hint of the selected method and hides `row` when there is none or purist mode hides reactions. */
export function renderReactionHint(row: HTMLElement, host: HTMLElement, devices: readonly InputDevice[], reactionsVisible: boolean, bindings: Readonly<Bindings>): void {
  host.innerHTML = '';
  row.hidden = !reactionsVisible || devices.length === 0;
  if (row.hidden) return;
  for (const device of devices) {
    const line = document.createElement('div');
    line.innerHTML = reactionHint(device, bindings);
    host.appendChild(line);
  }
}
