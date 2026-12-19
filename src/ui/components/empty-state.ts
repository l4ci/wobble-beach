import { icon } from './icon';
import { registry as achievements } from '../../render/icons/achievement-registry';
import { registry as marks } from '../../render/icons/mark-registry';
import { esc } from '../dom';

const drawings = { ...achievements, ...marks };
/** The icons an empty state may show: all from the game's icon set. */
export type EmptyStateIconId = 'achievement:people' | 'achievement:trophy' | 'achievement:film' | 'mark:person';

export interface EmptyStateOptions {
  icon: EmptyStateIconId;
  /** Already translated; escaped here. */
  text: string;
  /** Class of the text line: the screen's own status class, so its spacing and its selectors stay. */
  textClass: string;
  /** The text line is a status region (`role="status"`), as every empty line of the lists was before the icon. */
  live?: boolean;
  /** Class of the wrapper, for a screen that names its empty state. */
  className?: string;
  /** Markup of the action under the text (a button); the caller owns its id and handler. */
  action?: string;
}

/**
 * An empty list or a "sign in to see this" panel (#2614): the icon above its text, then an optional action, centred. One look for every
 * menu screen. The icon is decoration (`aria-hidden`); the text is the message.
 */
export function emptyState(o: EmptyStateOptions): string {
  const live = o.live ? ' role="status" aria-live="polite"' : '';
  return `<div class="empty-state${o.className ? ` ${o.className}` : ''}"><span class="empty-icon" aria-hidden="true">${icon(o.icon, drawings)}</span>`
    + `<p class="${o.textClass}"${live}>${esc(o.text)}</p>${o.action ?? ''}</div>`;
}
