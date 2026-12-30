// Profile visibility (#2325 T3): Public, Friends (#2326) or Private as a joined strip, in the Account
// window. It replaces the switch "Hide me on the leaderboard" (Private is today's hidden). The caller owns the value and the write.
import type { BoardVisibility } from '@wobble/shared/protocol';
import { t, type TextKey } from '../../i18n';
import { choiceStrip } from './choice-strip';

const OPTIONS: readonly { value: BoardVisibility; key: TextKey }[] = [
  { value: 'public', key: 'screens.profile.visibilityPublic' },
  { value: 'friends', key: 'screens.profile.visibilityFriends' },
  { value: 'private', key: 'screens.profile.visibilityPrivate' },
];

/**
 * Draws the strip into `el` (rebuilt on every call). `onPick` runs only for the other value; `locked` (a write in flight, no
 * entry read yet) keeps the options readable and focusable but picks nothing. `labelledBy` names the group. The write answers
 * later and rebuilds the strip, so an option that had the focus hands it to its rebuilt twin.
 */
export function visibilityChoice(el: HTMLElement, visibility: BoardVisibility, onPick: (v: BoardVisibility) => void, labelledBy: string, locked = false): void {
  const focused = [...el.querySelectorAll('button')].findIndex(b => b === document.activeElement);
  choiceStrip(el, OPTIONS.map(o => ({ value: o.value, label: t(o.key) })), visibility, v => { if (!locked && v !== visibility) onPick(v); }, labelledBy);
  el.classList.toggle('locked', locked);
  const buttons = el.querySelectorAll('button');
  if (locked) buttons.forEach(b => { b.setAttribute('aria-disabled', 'true'); });
  if (focused >= 0) buttons[focused]?.focus({ preventScroll: true });
}
