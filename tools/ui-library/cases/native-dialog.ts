import { decl } from './native-dialog.decl';
export { order } from './native-dialog.decl';
import type { LibraryCase } from '../types';
import { boardHtml } from '../../../src/ui/components/board';
import { nativeDialog } from '../../../src/ui/components/native-dialog';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const answered = (value: string): void => { document.documentElement.dataset.dialogAnswer = value; };
/** Opens from the opener, so each state starts with the opener holding the focus. */
const openDialog = (): void => { if (!el<HTMLDialogElement>('native-dialog').open) el('native-dialog-opener').click(); };

export const nativeDialogCases: LibraryCase[] = [{
  ...decl('native-dialog'), presentation: 'atom', cellHeight: 360, title: 'Native dialog · open, dismissed, focus return', group: 'Feedback', owners: ['global'],
  description: 'The one module behind the fullscreen offer, the referral offer and the navigation-leave question, on a beach board: the given button takes the focus, keys stay inside, and Escape or a press and release both on the dim ask the owner to dismiss. Closing gives the focus back to the opener. Each offer adds only its content and its answer.',
  sources: [{ file: 'src/ui/components/native-dialog.ts', symbol: 'nativeDialog', selector: '#native-dialog' }],
  capabilities: 'Real dialog module on the board host; placeholder buttons record the answer.',
  expectations: [
    { state: 'open', selector: '#native-dialog[open] #native-dialog-no', focused: true, act: () => openDialog() },
    { state: 'dismissed', selector: 'html[data-dialog-answer="dismissed"]', absent: '#native-dialog[open]',
      act: () => {
        openDialog();
        const dialog = el('native-dialog');
        for (const type of ['pointerdown', 'pointerup']) dialog.dispatchEvent(new PointerEvent(type, { bubbles: true }));
        dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      } },
    { state: 'focus-return', selector: '#native-dialog-opener', focused: true, absent: '#native-dialog[open]',
      act: () => { openDialog(); el('native-dialog-no').click(); } },
  ],
  async mount(fixture) {
    document.body.insertAdjacentHTML('beforeend', `<button type="button" class="chip" id="native-dialog-opener">Open dialog</button>${boardHtml({
      id: 'native-dialog', titleKey: 'screens.fullscreen.title', size: 'narrow', modal: true,
      body: '<p>Placeholder question.</p>',
      foot: '<button type="button" id="native-dialog-no">No</button><button type="button" class="primary" id="native-dialog-yes">Yes</button>',
    })}`);
    const dialog = el<HTMLDialogElement>('native-dialog');
    const settle = (value: string): void => { modal.close(); answered(value); fixture.emit({ name: `dialog.${value}` }); };
    const modal = nativeDialog(dialog, { dismiss: () => settle('dismissed'), dimTap: true });
    el('native-dialog-opener').addEventListener('click', () => { answered('pending'); modal.show(el('native-dialog-no')); });
    el('native-dialog-no').addEventListener('click', () => settle('no'));
    el('native-dialog-yes').addEventListener('click', () => settle('yes'));
    // Counts keys that escape the dialog to the page, where the game controls listen.
    addEventListener('keydown', () => { document.documentElement.dataset.keysOutside = String(Number(document.documentElement.dataset.keysOutside ?? 0) + 1); });
    el('native-dialog-opener').focus();
  },
}];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = nativeDialogCases;
