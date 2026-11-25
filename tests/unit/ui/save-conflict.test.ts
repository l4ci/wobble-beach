import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountSaveConflict } from '../../../src/ui/components/save-conflict';
import { setLang } from '../../../src/i18n';
import type { AccountSaveConflict, AccountSaveView } from '../../../src/ui/contracts/account';

/** A `<dialog>` double: it keeps the markup and "clicks" the button named by an attribute, unless that button is disabled. */
function fakeDialog() {
  const listeners = new Map<string, (event: unknown) => void>();
  let html = '';
  const dialog = {
    id: '', className: '', open: false, attrs: {} as Record<string, string>,
    setAttribute(name: string, value: string) { dialog.attrs[name] = value; },
    get innerHTML() { return html; }, set innerHTML(v: string) { html = v; },
    addEventListener: (name: string, cb: (event: unknown) => void) => listeners.set(name, cb),
    showModal() { dialog.open = true; }, close() { dialog.open = false; },
    querySelector: () => ({ focus() {} }), contains: () => true,
    fire: (name: string, event: object = {}) => listeners.get(name)?.({ preventDefault() {}, stopPropagation() {}, ...event }),
    /** Presses `<button … attr="value">`; false when it does not exist or is disabled. */
    press(attr: string, value: string): boolean {
      const tag = new RegExp(`<button[^>]*${attr}="${value}"[^>]*>`).exec(html)?.[0];
      if (!tag || / disabled/.test(tag)) return false;
      dialog.fire('click', { target: { closest: () => ({ dataset: { [attr === 'data-keep' ? 'keep' : 'act']: value } }) } });
      return true;
    },
  };
  return dialog;
}

const doc = (key: string, body: unknown) => ({ key, body, updatedAt: 1 });
const save = (source: 'local' | 'account' | 'tab', name: string, games: number) =>
  ({ source, collection: [doc('profile:p', { name }), doc('stats:p', { games, wins: 1, xp: 5 })] });
const pair = (): AccountSaveConflict => ({ local: save('local', 'LocalAnn', 7), other: save('account', '<b>Cloud</b>', 40) });

let dialog: ReturnType<typeof fakeDialog>;
beforeEach(() => {
  setLang('en');
  dialog = fakeDialog();
  vi.stubGlobal('document', { createElement: () => dialog, activeElement: null });
});
afterEach(() => vi.unstubAllGlobals());

function setup(conflict: AccountSaveConflict | null = pair(), guestImportNote?: () => boolean) {
  const view = { scope: 'a', epoch: 1, busy: false, status: 'conflict', conflict } as { -readonly [K in keyof AccountSaveView]: AccountSaveView[K] };
  const resolve = vi.fn(async (_keep: 'local' | 'other') => {});
  const onLater = vi.fn();
  const account = { saves: { view, actions: { resolve, refresh: async () => {}, newDevice: async () => {} } } };
  const popup = mountSaveConflict({ append() {} } as unknown as HTMLElement, { account }, { onLater, ...(guestImportNote ? { guestImportNote } : {}) });
  return { popup, view, resolve, onLater };
}

describe('save conflict popup', () => {
  it('opens on the selection with both saves, their places and summaries, and escapes names', () => {
    const { popup } = setup();
    expect(popup.isOpen()).toBe(false);
    popup.open();
    expect(popup.isOpen()).toBe(true);
    const html = dialog.innerHTML;
    expect(html).toContain('On this device'); expect(html).toContain('In the account');
    expect(html).toContain('LocalAnn'); expect(html).toContain('7 games');
    expect(html).toContain('&lt;b&gt;Cloud&lt;/b&gt;'); expect(html).not.toContain('<b>Cloud');
    expect(html.match(/data-keep=/g)).toHaveLength(2);
    expect(html).toContain('the other one is removed');
    expect(dialog.attrs['aria-labelledby']).toBe('save-conflict-title');
  });
  it('does not open without a conflict', () => {
    const { popup } = setup(null);
    popup.open();
    expect(popup.isOpen()).toBe(false);
  });
  it('names the kept and the deleted save in the confirm step', () => {
    const { popup } = setup();
    popup.open();
    expect(dialog.press('data-keep', 'other')).toBe(true);
    expect(dialog.innerHTML).toContain('Delete and keep');
    expect(dialog.innerHTML).toMatch(/You keep: In the account \([^)]*40 games/);
    expect(dialog.innerHTML).toMatch(/deleted for good: On this device \([^)]*7 games/);
    dialog.press('data-act', 'back');
    dialog.press('data-keep', 'local');
    expect(dialog.innerHTML).toMatch(/You keep: On this device/);
    expect(dialog.innerHTML).toMatch(/deleted for good: In the account/);
  });
  it('Back returns to the selection and calls nothing', () => {
    const { popup, resolve, onLater } = setup();
    popup.open();
    dialog.press('data-keep', 'local'); dialog.press('data-act', 'back');
    expect(dialog.innerHTML.match(/data-keep=/g)).toHaveLength(2);
    expect(resolve).not.toHaveBeenCalled(); expect(onLater).not.toHaveBeenCalled();
    expect(popup.isOpen()).toBe(true);
  });
  it('Confirm resolves with the chosen side and closes once the conflict is gone', async () => {
    for (const [side, keep] of [['local', 'local'], ['other', 'other']] as const) {
      const { popup, view, resolve } = setup();
      resolve.mockImplementation(async () => { view.conflict = null; view.status = 'ready'; });
      popup.open(); dialog.press('data-keep', side); dialog.press('data-act', 'confirm');
      await vi.waitFor(() => expect(popup.isOpen()).toBe(false));
      expect(resolve).toHaveBeenCalledExactlyOnceWith(keep);
    }
  });
  it('disables its buttons while busy and while a choice is settling', async () => {
    const { popup, view, resolve } = setup();
    let finish = () => {};
    resolve.mockImplementation(() => new Promise<void>(r => { finish = r; }));
    popup.open(); dialog.press('data-keep', 'local');
    view.busy = true; popup.render();
    expect(dialog.press('data-act', 'confirm')).toBe(false);
    view.busy = false; popup.render();
    dialog.press('data-act', 'confirm');
    expect(dialog.press('data-act', 'confirm')).toBe(false);
    expect(dialog.press('data-act', 'back')).toBe(false);
    finish();
    // The conflict is still set: the selection shows again.
    await vi.waitFor(() => expect(dialog.press('data-keep', 'local')).toBe(true));
    expect(resolve).toHaveBeenCalledOnce();
  });
  it('shows the selection again with the current pair when the choice failed', async () => {
    const { popup, view, resolve } = setup();
    const again = pair();
    resolve.mockImplementation(async () => { view.conflict = again; });
    popup.open(); dialog.press('data-keep', 'local'); dialog.press('data-act', 'confirm');
    await vi.waitFor(() => expect(dialog.innerHTML.match(/data-keep=/g)).toHaveLength(2));
    expect(popup.isOpen()).toBe(true);
  });
  it('goes back to the selection when the conflict changes to another object', () => {
    const { popup, view } = setup();
    popup.open(); dialog.press('data-keep', 'local');
    popup.render();
    expect(dialog.innerHTML).toContain('Delete and keep');
    view.conflict = { local: save('local', 'LocalAnn', 8), other: save('account', 'Cloud', 40) };
    popup.render();
    expect(dialog.innerHTML.match(/data-keep=/g)).toHaveLength(2);
    expect(dialog.innerHTML).toContain('8 games');
  });
  it('closes when the conflict resolves elsewhere', () => {
    const { popup, view } = setup();
    popup.open();
    view.conflict = null; view.status = 'ready'; popup.render();
    expect(popup.isOpen()).toBe(false);
  });
  it('Decide later and Escape close without a choice and report the conflict', () => {
    const { popup, view, resolve, onLater } = setup();
    popup.open(); dialog.press('data-act', 'later');
    expect(popup.isOpen()).toBe(false);
    expect(onLater).toHaveBeenCalledExactlyOnceWith(view.conflict);
    popup.open(); dialog.fire('cancel');
    expect(popup.isOpen()).toBe(false); expect(onLater).toHaveBeenCalledTimes(2);
    expect(resolve).not.toHaveBeenCalled();
  });

  describe('guest import note (#1347)', () => {
    const NOTE = 'Gold and items from guest play are not carried over to your account.';
    it('shows one note line under the text on the selection step while the option says so', () => {
      let live = true;
      const { popup } = setup(pair(), () => live);
      popup.open();
      expect(dialog.innerHTML).toContain(`<p class="sc-note">${NOTE}</p>`);
      expect(dialog.innerHTML.indexOf('sc-note')).toBeGreaterThan(dialog.innerHTML.indexOf('id="save-conflict-text"'));
      expect(dialog.innerHTML.indexOf('sc-note')).toBeLessThan(dialog.innerHTML.indexOf('sc-cards'));
      live = false; popup.render();
      expect(dialog.innerHTML).not.toContain('sc-note');
    });
    it('keeps the confirm step and a popup without the option exactly as before', () => {
      const plain = setup();
      plain.popup.open();
      const before = dialog.innerHTML;
      expect(before).not.toContain('sc-note');
      plain.popup.close(); dialog.innerHTML = '';
      const off = setup(pair(), () => false);
      off.popup.open();
      expect(dialog.innerHTML).toBe(before);
      off.popup.close(); dialog.innerHTML = '';
      const on = setup(pair(), () => true);
      on.popup.open(); dialog.press('data-keep', 'other');
      expect(dialog.innerHTML).toContain('data-act="confirm"');
      expect(dialog.innerHTML).not.toContain('sc-note');
    });
  });
});
