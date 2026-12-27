import { decl } from './popup-menu.decl';
export { order } from './popup-menu.decl';
import type { LibraryCase } from '../types';
import { createPopupMenu } from '../../../src/ui/components/popup-menu';
import { specimen } from '../scaffold';
import { t } from '../../../src/i18n';

const el = (id: string): HTMLElement => document.getElementById(id)!;
let close = (): void => {};
const show = (id: string) => (): void => { close(); el(id).click(); };

const popupMenu: LibraryCase = {
  ...decl('popup-menu'), group: 'Controls', presentation: 'atom', owners: ['m-friends'],
  // A set size: the menu opens above its button only where the frame ends below it, so the frames must not grow.
  viewports: Object.fromEntries(['open', 'closed', 'above', 'picked'].map(state => [state, { width: 360, height: 320 }])),
  title: 'Popup menu · open, above, closed, picked',
  description: 'The small menu behind the three dots of a friend (#2987): a link and, set apart below it, a removal. It opens below its button and above it where the room below is short. A tap outside, a second tap, Escape and Back close it and give the focus back to the button; the pad stays inside while it is open.',
  sources: [{ file: 'src/ui/components/popup-menu.ts', symbol: 'createPopupMenu', selector: '.popup-menu' }],
  capabilities: 'Production menu over plain buttons; the action is emitted as `popup-menu.remove`.',
  expectations: [
    { state: 'open', selector: '.popup-menu:not([hidden]) a[data-entry="visit"]', focused: true, text: () => t('screens.friends.visit'), also: '#popup-menu-top[aria-expanded="true"]', act: show('popup-menu-top') },
    { state: 'open', selector: '.popup-menu a + button.danger[data-entry="remove"]', role: 'button', text: () => t('screens.friends.remove') },
    { state: 'closed', selector: '#popup-menu-top[aria-expanded="false"]', absent: '.popup-menu', act: () => close() },
    { state: 'above', selector: '.popup-menu:not([hidden]) a[data-entry="visit"]', focused: true, also: '#popup-menu-bottom[aria-expanded="true"]', act: show('popup-menu-bottom') },
    { state: 'above', selector: '.popup-menu a + button.danger[data-entry="remove"]', role: 'button', text: () => t('screens.friends.remove') },
    { state: 'picked', selector: '#popup-menu-top[aria-expanded="false"]', absent: '.popup-menu', act: () => { show('popup-menu-top')(); document.querySelector<HTMLElement>('.popup-menu [data-entry="remove"]')!.click(); } },
  ],
  async mount({ card, emit }) {
    const host = specimen(card, 'createPopupMenu()');
    // Both buttons stand inside the card: the menu closes when its button is outside of it.
    host.style.cssText = 'position:relative;height:calc(100vh - 90px)';
    host.insertAdjacentHTML('beforeend', ['top', 'bottom'].map(at => `<button type="button" class="btn" id="popup-menu-${at}" aria-haspopup="dialog" aria-expanded="false"${at === 'bottom' ? ' style="position:absolute;right:0;bottom:8px"' : ''}>${t('screens.friends.more')}</button>`).join(''));
    const menu = createPopupMenu(card);
    close = () => menu.close();
    for (const opener of host.querySelectorAll<HTMLElement>('button')) opener.addEventListener('click', () => menu.open(opener, 'Ada', [
      { id: 'visit', label: t('screens.friends.visit'), href: location.hash || '#' },
      { id: 'remove', label: t('screens.friends.remove'), danger: true, run: () => emit({ name: 'popup-menu.remove' }) },
    ]));
  },
};

export const catalogCases = [popupMenu];
