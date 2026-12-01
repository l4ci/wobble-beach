import { decl } from './modal-popup.decl';
export { order } from './modal-popup.decl';
import type { LibraryCase } from '../types';
import { mountModalPopup } from '../../../src/ui/components/modal-popup';
import { createMenuKeyboard } from '../../../src/ui/keyboard-nav';
import { menuBack } from '../../../src/ui/menu-nav';
import { closeButton } from '../../../src/ui/components/close-button';
import type { ScreenRouter } from '../../../src/ui/router';

declare global { interface Window { __modalPopupFixture?: { back(): void } } }

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const openPopup = (): void => { el('popup-host').hidden = false; if (el('popup').hidden) el('popup-opener').click(); };

export const modalPopupCases: LibraryCase[] = [{
  ...decl('modal-popup'), title: 'Modal popup · open, closed, focus return', group: 'Screens', owners: ['global'],
  description: 'The one popup module behind the rules popup and the weekly event popup, on a bare screen: the rest of the screen is inert while it is open, the close button takes the focus, Tab wraps, arrows move inside, and the close button, the backdrop, Escape and Back close it and give the focus back to the opener. Leaving the screen closes it without moving the focus.',
  sources: [{ file: 'src/ui/components/modal-popup.ts', symbol: 'mountModalPopup', selector: '#popup' }],
  capabilities: 'Real popup module, menu keyboard and Back step; placeholder content.',
  expectations: [
    { state: 'open', selector: '#popup:not([hidden]) #popup-close', focused: true, also: '#popup-opener[aria-expanded="true"]', act: () => openPopup() },
    { state: 'open', selector: '#popup:modal' },
    // Left with the screen: closed, nothing takes the focus.
    { state: 'closed', selector: '#popup-opener[aria-expanded="false"]', absent: '#popup:not([hidden]), #popup:modal, #popup-opener:focus',
      act: async () => { openPopup(); el('popup-host').hidden = true; await Promise.resolve(); el('popup-host').hidden = false; } },
    { state: 'focus-return', selector: '#popup-opener[aria-expanded="false"]', focused: true, absent: '#popup:not([hidden]), #popup:modal',
      act: () => { openPopup(); el('popup-close').click(); } },
  ],
  async mount() {
    const host = document.createElement('div'); host.id = 'popup-host';
    host.innerHTML = `<div id="popup-behind"><button type="button" class="chip" id="popup-opener" aria-haspopup="dialog" aria-expanded="false" aria-controls="popup">Open popup</button></div>
      <dialog class="modal-pop" id="popup" role="dialog" aria-modal="true" aria-labelledby="popup-title" hidden><section class="board narrow">
        <div class="ptitle"><h1 id="popup-title">Popup</h1></div>
        <div class="board-body"><button type="button" class="chip" id="popup-first">First</button> <button type="button" class="chip" id="popup-second">Second</button></div>
        ${closeButton('popup-close', 'screens.common.close')}
      </section></dialog>`;
    const menu = el('menu'); menu.append(host);
    const popup = mountModalPopup({ pop: el<HTMLDialogElement>('popup'), host, opener: el('popup-opener'), closeButton: el('popup-close') });
    el('popup-opener').addEventListener('click', () => { popup.open(); });
    // As in the game (input/keyboard.ts): Escape is a Back step, every other key goes to the menu keyboard.
    const router = { visible: () => host.id, primaryOf: () => null } as unknown as ScreenRouter;
    const keyboard = createMenuKeyboard(menu, router, () => menuBack({ router, tourDone: () => false }));
    addEventListener('keydown', e => { if (e.code !== 'Escape') keyboard.menuKey(e); });
    window.__modalPopupFixture = { back: () => keyboard.menuAction('back') };
  },
}];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = modalPopupCases;
