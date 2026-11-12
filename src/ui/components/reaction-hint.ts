import type { InputDevice } from '../../profile/input-selection';
import { BTN_REACT } from '../../input/gamepad';
import { TRIGGER } from '../../input/keyboard';
import { t } from '../../i18n';

/** Name of the gamepad button in the standard mapping (index 0-3: A B X Y). */
const PAD_BUTTON = ['A', 'B', 'X', 'Y'];
const keyName = (code: string): string => code === 'Period' ? '.' : code.replace(/^Key/, '');

/** One sentence: how this input method opens, aims and sends a reaction. Tilt plays on the touch button. */
export function reactionHint(device: InputDevice): string {
  switch (device) {
    case 'mouse': return t('screens.settings.reactions.mouse');
    case 'wasd': return t('screens.settings.reactions.wasd', { key: keyName(TRIGGER.wasd) });
    case 'arrows': return t('screens.settings.reactions.arrows', { key: keyName(TRIGGER.arrows) });
    case 'gamepad': return t('screens.settings.reactions.gamepad', { key: PAD_BUTTON[BTN_REACT] });
    case 'touch': case 'tilt': return t('screens.settings.reactions.touch');
  }
}

/** Fills `host` with the hint of the selected method and hides `row` when there is none or purist mode hides reactions. */
export function renderReactionHint(row: HTMLElement, host: HTMLElement, devices: readonly InputDevice[], reactionsVisible: boolean): void {
  host.innerHTML = '';
  row.hidden = !reactionsVisible || devices.length === 0;
  if (row.hidden) return;
  for (const device of devices) {
    const line = document.createElement('div');
    line.textContent = reactionHint(device);
    host.appendChild(line);
  }
}
