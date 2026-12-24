// Profile visibility (#2325 T3): Public, Friends (#2326) or Private as three chips, on the profile settings and on the leaderboard
// screen. It replaces the switch "Hide me on the leaderboard" (Private is today's hidden). The caller owns the value and the write.
import type { BoardVisibility } from '@wobble/shared/protocol';
import { t, type TextKey } from '../../i18n';
import { chips } from './chips';

const OPTIONS: readonly { value: BoardVisibility; key: TextKey }[] = [
  { value: 'public', key: 'screens.profile.visibilityPublic' },
  { value: 'friends', key: 'screens.profile.visibilityFriends' },
  { value: 'private', key: 'screens.profile.visibilityPrivate' },
];

/**
 * Draws the three chips into `el` (rebuilt on every call). `onPick` runs only for the other value; `locked` (a write in flight, no
 * entry read yet) keeps the chips readable and focusable but picks nothing. The write
 * answers later and rebuilds the chips, so a chip that had the focus hands it to its rebuilt twin.
 */
export function visibilityChoice(el: HTMLElement, visibility: BoardVisibility, onPick: (v: BoardVisibility) => void, locked = false): void {
  const focused = [...el.querySelectorAll('button')].findIndex(b => b === document.activeElement);
  chips(el, OPTIONS.map(o => ({ value: o.value, label: t(o.key) })), visibility, v => { if (v !== visibility) onPick(v); }, locked);
  const buttons = el.querySelectorAll('button');
  buttons.forEach(b => { b.type = 'button'; });
  if (focused >= 0) buttons[focused]?.focus({ preventScroll: true });
}
