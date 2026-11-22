import type { InputDevice } from '../../profile/input-selection';
import type { Bindings } from '../../config/bindings';
import { buttonLabel, keyLabel } from '../../config/binding-labels';
import { t } from '../../i18n';

/** One sentence: how this input method opens, aims and sends a reaction. Tilt plays on the touch button. */
export function reactionHint(device: InputDevice, bindings: Readonly<Bindings>): string {
  switch (device) {
    case 'mouse': return t('screens.settings.reactions.mouse');
    case 'wasd': return t('screens.settings.reactions.wasd', { key: keyLabel(bindings.wasd.trigger!) });
    case 'arrows': return t('screens.settings.reactions.arrows', { key: keyLabel(bindings.arrows.trigger!) });
    case 'gamepad': return t('screens.settings.reactions.gamepad', { key: buttonLabel(bindings.pad.trigger!) });
    case 'touch': case 'tilt': return t('screens.settings.reactions.touch');
  }
}

/** Fills `host` with the hint of the selected method and hides `row` when there is none or purist mode hides reactions. */
export function renderReactionHint(row: HTMLElement, host: HTMLElement, devices: readonly InputDevice[], reactionsVisible: boolean, bindings: Readonly<Bindings>): void {
  host.innerHTML = '';
  row.hidden = !reactionsVisible || devices.length === 0;
  if (row.hidden) return;
  for (const device of devices) {
    const line = document.createElement('div');
    line.textContent = reactionHint(device, bindings);
    host.appendChild(line);
  }
}
