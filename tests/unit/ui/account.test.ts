import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountDeleteModel, kontoModel, mountAccountTab, snapshotTitle } from '../../../src/ui/screens/account';
import { loginCodeHtml } from '../../../src/ui/components/login-code';
import { mountSettings } from '../../../src/ui/screens/settings';
import { backStep } from '../../../src/ui/menu-nav';
import { setLang, t } from '../../../src/i18n';
import type { UiContext } from '../../../src/ui/context';
import type { AccountSaveView, AccountView } from '../../../src/ui/contracts/account';

// Screen behavior uses the same small DOM seam as other screen unit tests.

const guest: AccountView = { enabled: true, session: null, status: 'idle', pendingConfirmation: false, busy: false };
const session = { accountId: 'a1', isAdmin: false, email: 'p@example.com', csrfToken: 'c' };
const signedIn: AccountView = { ...guest, session };
afterEach(() => { setLang('de'); vi.unstubAllGlobals(); });

type Target = { closest: () => { dataset: Record<string, string>; hasAttribute(name: string): boolean } };
function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  function node() {
    const listeners = new Map<string, (event: { preventDefault(): void; target?: Target }) => void>();
    let html = '';
    const self = {
      hidden: true, disabled: false, textContent: '', value: '', valid: true, style: {}, id: '',
      writes: 0, attrs: {} as Record<string, string>,
      get innerHTML() { return html; }, set innerHTML(v: string) { html = v; self.writes++; },
      addEventListener: (name: string, callback: (event: { preventDefault(): void; target?: Target }) => void) => listeners.set(name, callback),
      fire: (name: string, target?: Target) => listeners.get(name)?.({ preventDefault() {}, target }),
      checkValidity() { return this.valid; },
      querySelectorAll: () => [], querySelector: () => ({ insertAdjacentHTML: insert }),
      insertAdjacentHTML: insert, append() {}, replaceChildren() {}, setAttribute(name: string, value: string) { self.attrs[name] = value; }, focus: vi.fn(), select: vi.fn(),
    };
    return self;
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  function insert(_position: string, html: string) { for (const match of html.matchAll(/id="([^"]+)"/g)) get(match[1]); }
  vi.stubGlobal('document', { getElementById: get, createElement: node });
  const root = node();
  /** Click a delegated control inside the pane, described by its data attributes. */
  const press = (dataset: Record<string, string>) => root.fire('click', { closest: () => ({ dataset, hasAttribute: (name: string) => name === 'data-back' && 'back' in dataset }) });
  return { get, nodes, root: root as unknown as HTMLElement, press, rootNode: root };
}

const noActions = { refresh: async () => {}, select: async () => {}, restore: async () => {}, loadSnapshots: async () => {}, newDevice: async () => {}, playAsGuest: async () => {} };
function saveView(status: AccountSaveView['status'], extra: Partial<AccountSaveView> = {}): AccountSaveView {
  return { scope: 'a1', epoch: 1, busy: false, guestHeld: false, status, candidates: [], snapshots: [], ...extra };
}
function context(view: AccountView = guest, saves?: { view: AccountSaveView; actions?: Record<string, unknown> }) {
  const actions = { refresh: vi.fn(async () => {}), requestLink: vi.fn(async (_email: string) => {}), confirm: vi.fn(async () => {}), submitCode: vi.fn(async (_code: string) => {}), logout: vi.fn(async () => {}) };
  const open = vi.fn();
  const router = { show: vi.fn() };
  const account = { view, actions, open, ...(saves ? { saves: { view: saves.view, actions: { ...noActions, ...saves.actions } } } : {}) };
  return { actions, open, router, ctx: { account, router, session: {}, actions: {} } as unknown as UiContext };
}

// One row per state: identity, form mode, status text, action and link.
const rows: [string, AccountView, AccountSaveView | undefined, { form: string; text: string; action?: string; link?: string; identity?: string }][] = [
    ['guest', guest, undefined, { form: 'send', text: 'account.status.guest', identity: 'Du spielst als Gast.' }],
    ['signed-out', { ...guest, status: 'signed-out' }, undefined, { form: 'send', text: 'account.status.signed-out' }],
    ['sent', { ...guest, status: 'sent' }, undefined, { form: 'resend', text: 'account.status.sent' }],
    ['error', { ...guest, status: 'error' }, undefined, { form: 'send', text: 'account.status.error' }],
    ['wrong-code keeps the mail form as resend', { ...guest, status: 'wrong-code' }, undefined, { form: 'resend', text: 'account.status.wrong-code' }],
    ['code-locked asks for a new mail', { ...guest, status: 'code-locked' }, undefined, { form: 'send', text: 'account.status.code-locked' }],
    ['code-expired asks for a new mail', { ...guest, status: 'code-expired' }, undefined, { form: 'send', text: 'account.status.code-expired' }],
    ['invalid-link', { ...guest, status: 'invalid-link' }, undefined, { form: 'send', text: 'account.status.invalid-link' }],
    ['wrong-browser', { ...guest, status: 'wrong-browser' }, undefined, { form: 'send', text: 'account.status.wrong-browser' }],
    ['rate-limited', { ...guest, status: 'rate-limited' }, undefined, { form: 'send', text: 'account.status.rate-limited' }],
    ['unavailable', { ...guest, status: 'unavailable' }, undefined, { form: 'send', text: 'account.status.unavailable' }],
    ['cloud-deleted', { ...guest, status: 'cloud-deleted' }, undefined, { form: 'send', text: 'account.status.cloud-deleted' }],
    ['guest, disabled save reads as guest', guest, saveView('disabled', { scope: null }), { form: 'send', text: 'account.status.guest' }],
    ['pending confirmation', { ...guest, pendingConfirmation: true }, undefined, { form: 'resend', text: 'account.status.pending', action: 'confirm' }],
    ['pending confirmation names the target address', { ...guest, pendingConfirmation: true, pendingAccount: 'p***@example.com' }, undefined, { form: 'resend', text: 'account.status.pending', action: 'confirm' }],
    ['pending confirmation wins over a session', { ...signedIn, pendingConfirmation: true }, saveView('ready'), { form: 'resend', text: 'account.status.pending', action: 'confirm', identity: 'Angemeldet als p@example.com' }],
    ['invalid-link with a session', { ...signedIn, status: 'invalid-link' }, saveView('ready'), { form: 'resend', text: 'account.status.invalid-link' }],
    ['choose', signedIn, saveView('choose'), { form: 'hidden', text: 'account.status.choose' }],
    ['conflict', signedIn, saveView('conflict'), { form: 'hidden', text: 'account.status.choose' }],
    ['device-bound', signedIn, saveView('device-bound'), { form: 'hidden', text: 'account.status.device-bound', action: 'connect' }],
    ['disabled', signedIn, saveView('disabled'), { form: 'hidden', text: 'account.status.disabled', action: 'reactivate' }],
    ['paused', signedIn, saveView('paused'), { form: 'hidden', text: 'account.status.paused', action: 'refresh' }],
    ['error', signedIn, saveView('error'), { form: 'hidden', text: 'account.status.saveError', action: 'refresh' }],
    ['rate-limited', signedIn, saveView('rate-limited'), { form: 'hidden', text: 'account.status.saveRateLimited', action: 'refresh' }],
    ['local-error', signedIn, saveView('local-error'), { form: 'hidden', text: 'account.status.local-error', action: 'refresh' }],
    ['ready', signedIn, saveView('ready'), { form: 'hidden', text: 'account.status.synced', link: 'backups' }],
    ['pending', signedIn, saveView('pending'), { form: 'hidden', text: 'account.status.synced', link: 'backups' }],
    ['ready, other scope has no backups', signedIn, saveView('ready', { scope: 'other' }), { form: 'hidden', text: 'account.status.synced' }],
    ['admin without email never shows the id', { ...guest, session: { ...session, email: undefined, isAdmin: true } }, saveView('ready'), { form: 'hidden', text: 'account.status.synced', link: 'backups', identity: 'Angemeldet · Admin' }],
];
describe('kontoModel', () => {
  it.each(rows)('%s', (_name, view, saves, want) => {
    const model = kontoModel(view, saves);
    expect(model.form).toBe(want.form);
    expect(model.status.text).toBe(want.text);
    expect(model.status.action).toBe(want.action);
    expect(model.status.link).toBe(want.link);
    if (want.identity) expect(model.identity).toBe(want.identity);
    expect(model.identity).not.toContain('a1');
    expect(model.showCandidates).toBe(saves?.status === 'choose' || saves?.status === 'conflict' ? !!view.session && !view.pendingConfirmation && view.status !== 'invalid-link' : false);
    expect(model.showLogout).toBe(!!view.session);
  });
  it('shows the masked target address in the pending-confirmation prompt', () => {
    setLang('en');
    const { status } = kontoModel({ ...guest, pendingConfirmation: true, pendingAccount: 'p***@example.com' }, undefined);
    expect(t(status.hint!, status.hintArgs)).toBe('Sign this browser in as p***@example.com.');
  });
  it('gates the guest link on a session and a held guest save', () => {
    expect(kontoModel(signedIn, saveView('ready', { guestHeld: true })).showGuestLink).toBe(true);
    expect(kontoModel(signedIn, saveView('ready', { guestHeld: false })).showGuestLink).toBe(false);
    expect(kontoModel({ ...guest, status: 'signed-out' }, saveView('signed-out', { guestHeld: true, scope: null })).showGuestLink).toBe(false);
  });
  it('has a translated text for every status in both languages', () => {
    for (const lang of ['de', 'en'] as const) {
      setLang(lang);
      for (const [, view, saves] of rows) {
        const { status } = kontoModel(view, saves);
        expect(t(status.text)).not.toBe(status.text);
        if (status.hint) expect(t(status.hint)).not.toBe(status.hint);
      }
    }
  });
});

describe('Konto tab render', () => {
  it('does not inject an account entry into settings, with or without the API', () => {
    for (const enabled of [false, true]) {
      const d = dom(); const c = context({ ...guest, enabled });
      mountSettings(d.root, c.ctx);
      expect(d.nodes.has('m-settings-account')).toBe(false);
    }
  });
  it('shows exactly one action button where the state names one, and none otherwise', () => {
    for (const [name, view, saves, want] of rows) {
      const d = dom(); const c = context(view, saves ? { view: saves } : undefined);
      mountAccountTab(d.root, c.ctx).render();
      const html = d.get('account-status').innerHTML;
      expect(html.match(/data-action=/g)?.length ?? 0, name).toBe(want.action ? 1 : 0);
      expect(html.match(/data-link=/g)?.length ?? 0, name).toBe(want.link ? 1 : 0);
    }
  });
  it('reads the session when the tab opens, and confirms only after the user presses the confirm button', () => {
    const d = dom(); const c = context({ ...guest, pendingConfirmation: true });
    const tab = mountAccountTab(d.root, c.ctx);
    expect(c.actions.confirm).not.toHaveBeenCalled();
    tab.activate();
    expect(c.router.show).not.toHaveBeenCalled();
    expect(c.actions.refresh).toHaveBeenCalledOnce();
    expect(c.actions.confirm).not.toHaveBeenCalled();
    expect(d.get('account-status').innerHTML).toContain('data-action="confirm"');
    expect(d.get('account-send').textContent).toBe('Link erneut senden');
    d.press({ action: 'confirm' }); expect(c.actions.confirm).toHaveBeenCalledOnce();
    // The profile's Close serves the Konto tab; the account has no Back of its own.
    expect(d.nodes.has('account-back')).toBe(false);
    expect(backStep('m-profile', false)).toEqual({ click: 'pf-back' });
  });
  it('validates email before requesting a link and clears submitted email from the card', () => {
    const d = dom(); const c = context(); mountAccountTab(d.root, c.ctx);
    const email = d.get('account-email'); email.value = 'bad'; email.valid = false;
    d.get('account-form').fire('submit'); expect(c.actions.requestLink).not.toHaveBeenCalled();
    email.value = 'a@example.com'; email.valid = true;
    d.get('account-form').fire('submit'); expect(c.actions.requestLink).toHaveBeenCalledWith('a@example.com');
    expect(email.value).toBe('');
  });
  it('locks mutations during requests', () => {
    const d = dom(); const c = context({ ...guest, busy: true, pendingConfirmation: true });
    mountAccountTab(d.root, c.ctx).render();
    for (const id of ['account-email', 'account-send', 'account-logout']) expect(d.get(id).disabled).toBe(true);
    expect(d.get('account-status').innerHTML).toContain('disabled');
  });
  it('renders server identity as text and provides sign out', () => {
    const d = dom(); const c = context({ ...guest, session: { accountId: '<b>server-id</b>', isAdmin: true, email: '<i>p@example.com</i>', csrfToken: 'secret' } }, { view: saveView('ready', { scope: '<b>server-id</b>' }) });
    mountAccountTab(d.root, c.ctx).render();
    expect(d.get('account-identity').textContent).toBe('Angemeldet als <i>p@example.com</i> · Admin');
    expect(d.get('account-identity').innerHTML).toBe('');
    expect(d.get('account-form').hidden).toBe(true);
    expect(d.get('account-logout').hidden).toBe(false);
    d.get('account-logout').fire('click'); expect(c.actions.logout).toHaveBeenCalledOnce();
  });
  it.each(['de', 'en'] as const)('shows rejected-link feedback and fresh-link recovery even with a live session in %s', lang => {
    setLang(lang);
    for (const view of [{ ...guest, status: 'invalid-link' as const }, { ...signedIn, status: 'invalid-link' as const }]) {
      const d = dom(); const c = context(view, view.session ? { view: saveView('ready') } : undefined);
      mountAccountTab(d.root, c.ctx).render();
      expect(d.get('account-status').innerHTML).toContain(lang === 'en'
        ? 'The link has expired or was already used. Request a new link.'
        : 'Der Link ist abgelaufen oder wurde bereits verwendet. Fordere einen neuen Link an.');
      expect(d.get('account-form').hidden).toBe(false);
      expect(d.get('account-status').innerHTML).not.toContain('data-action');
    }
  });
  it('shows the signed-out notice with the re-login form', () => {
    const d = dom(); const c = context({ ...guest, status: 'signed-out' });
    mountAccountTab(d.root, c.ctx).render();
    expect(d.get('account-status').innerHTML).toContain('Abgemeldet · Gaststand aktiv');
    expect(d.get('account-form').hidden).toBe(false);
    expect(d.get('account-logout').hidden).toBe(true);
  });
  it('announces the status line only when its text changes', () => {
    const d = dom(); const c = context(signedIn, { view: saveView('ready') });
    const tab = mountAccountTab(d.root, c.ctx);
    const live = d.get('account-status');
    tab.render(); expect(live.writes).toBe(1); expect(live.attrs['aria-live']).toBe('polite');
    tab.render(); expect(live.writes).toBe(1);
    // Same text, different button state: rewritten silently.
    (c.ctx.account as { view: AccountView }).view = { ...signedIn, busy: true };
    tab.render(); expect(live.writes).toBe(2); expect(live.attrs['aria-live']).toBe('off');
    // New text: announced.
    (c.ctx.account as { saves: { view: AccountSaveView } }).saves.view = saveView('paused');
    tab.render(); expect(live.writes).toBe(3); expect(live.attrs['aria-live']).toBe('polite');
  });
});

describe('Konto candidates, backups and guest link', () => {
  const collection = [{ key: 'profile:p', updatedAt: 0, body: { name: '<script>remote</script>' } }, { key: 'stats:p', updatedAt: 0, body: { games: 12, wins: 5, xp: 100 } }];
  it('shows candidates only while a save must be chosen, with escaped names and the account candidate primary', () => {
    const candidates = ['local', 'device', 'account'].map(source => ({ source: source as 'local' | 'device' | 'account', collection }));
    for (const status of ['disabled', 'signed-out', 'choose', 'conflict', 'ready', 'pending', 'paused', 'device-bound', 'rate-limited', 'error', 'local-error'] as const) {
      const select = vi.fn(async () => {});
      const d = dom(), c = context(signedIn, { view: saveView(status, { candidates }), actions: { select } });
      mountAccountTab(d.root, c.ctx).render();
      const html = d.get('account-candidates').innerHTML;
      if (status !== 'choose' && status !== 'conflict') { expect(html, status).toBe(''); continue; }
      expect(html).toContain('&lt;script&gt;remote&lt;/script&gt;'); expect(html).not.toContain('<script>');
      for (const source of ['local', 'device', 'account']) expect(html).toContain(`id="account-use-${source}"`);
      expect(html).toMatch(/class="btn primary" data-source="account"/);
      expect(html).not.toMatch(/class="btn primary" data-source="local"/);
      expect(html).toContain('12 Spiele'); expect(html).toContain('5 Siege'); expect(html).toContain('100 XP');
      d.press({ source: 'account' }); expect(select).toHaveBeenCalledWith('account');
      d.press({ source: 'local', localId: 'tab2' }); expect(select).toHaveBeenCalledWith('local', 'tab2');
    }
  });
  it('swaps the tab body for the backup list, loads snapshots on entry and returns with Zurück', () => {
    const loadSnapshots = vi.fn(async () => {}), restore = vi.fn(async () => {});
    const snapshots = [{ id: 's1', name: 'Before choice', revision: 2, collection }, { id: 's2', name: 'device before revision 1', revision: 1, collection }];
    const d = dom(), c = context(signedIn, { view: saveView('ready', { snapshots }), actions: { loadSnapshots, restore } });
    const tab = mountAccountTab(d.root, c.ctx); tab.render();
    expect(d.get('account-backups').hidden).toBe(true);
    d.press({ link: 'backups' });
    expect(loadSnapshots).toHaveBeenCalledOnce();
    expect(d.get('account-backups').hidden).toBe(false);
    const html = d.get('account-snapshots').innerHTML;
    expect(html.match(/data-restore-id=/g)).toHaveLength(2);
    d.press({ restoreId: 's1' }); expect(restore).toHaveBeenCalledWith('s1');
    d.press({ back: '' });
    expect(d.get('account-backups').hidden).toBe(true);
  });
  it('closes the backup list when the save status changes to choose', () => {
    const d = dom(), c = context(signedIn, { view: saveView('ready') });
    const tab = mountAccountTab(d.root, c.ctx); tab.render();
    d.press({ link: 'backups' });
    (c.ctx.account as { saves: { view: AccountSaveView } }).saves.view = saveView('choose', { candidates: [{ source: 'local', collection }] });
    tab.render();
    expect(d.get('account-backups').hidden).toBe(true);
    expect(d.get('account-candidates').innerHTML).toContain('account-use-local');
  });
  it('offers the guest-save link only with a session and a held guest save', () => {
    const playAsGuest = vi.fn(async () => {});
    const cases: [AccountView, AccountSaveView, boolean][] = [
      [signedIn, saveView('ready', { guestHeld: true }), true],
      [signedIn, saveView('ready', { guestHeld: false }), false],
      [{ ...guest, status: 'signed-out' }, saveView('signed-out', { guestHeld: true, scope: null }), false],
    ];
    for (const [view, saves, shown] of cases) {
      const d = dom(), c = context(view, { view: saves, actions: { playAsGuest } });
      mountAccountTab(d.root, c.ctx).render();
      expect(d.get('account-guest-link').hidden).toBe(!shown);
    }
    const d = dom(), c = context(signedIn, { view: saveView('ready', { guestHeld: true }), actions: { playAsGuest } });
    mountAccountTab(d.root, c.ctx).render();
    d.press({ link: 'guest' }); expect(playAsGuest).toHaveBeenCalledOnce();
  });
  it('wires the single action of each state to its handler', () => {
    const newDevice = vi.fn(async () => {}), reactivate = vi.fn(async () => {}), refresh = vi.fn(async () => {});
    const d = dom(), c = context(signedIn, { view: saveView('device-bound'), actions: { newDevice, reactivate, refresh } });
    mountAccountTab(d.root, c.ctx).render();
    d.press({ action: 'connect' }); expect(newDevice).toHaveBeenCalledOnce();
    d.press({ action: 'reactivate' }); expect(reactivate).toHaveBeenCalledOnce();
    d.press({ action: 'refresh' }); expect(c.actions.refresh).toHaveBeenCalledOnce(); expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('sign-in code field in the Konto tab', () => {
  it('is offered only while a mail is on its way and a code can still be tried', () => {
    const open = (view: AccountView) => kontoModel(view, undefined).showCode;
    expect(open({ ...guest, status: 'sent' })).toBe(true);
    expect(open({ ...guest, status: 'wrong-code' })).toBe(true);
    for (const status of ['idle', 'error', 'code-locked', 'code-expired', 'invalid-link', 'wrong-browser', 'rate-limited'] as const) expect(open({ ...guest, status }), status).toBe(false);
    expect(open({ ...guest, status: 'sent', enabled: false })).toBe(false);
    expect(open({ ...guest, status: 'sent', pendingConfirmation: true })).toBe(false);
    expect(kontoModel({ ...signedIn, status: 'sent' }, saveView('ready')).showCode).toBe(false);
  });
  it('shows the field after a sent mail, hides it otherwise, and hands the raw input to submitCode', () => {
    const d = dom(), c = context({ ...guest, status: 'sent' });
    mountAccountTab(d.root, c.ctx).render();
    expect(d.get('account-code-form').hidden).toBe(false);
    d.get('account-code').value = '123 456';
    d.get('account-code-form').fire('submit');
    expect(c.actions.submitCode).toHaveBeenCalledWith('123 456');
    const idle = dom(), ci = context(guest); mountAccountTab(idle.root, ci.ctx).render();
    expect(idle.get('account-code-form').hidden).toBe(true);
  });
  it('does not submit an empty field', () => {
    const d = dom(), c = context({ ...guest, status: 'sent' });
    mountAccountTab(d.root, c.ctx).render();
    d.get('account-code').value = '  ';
    d.get('account-code-form').fire('submit');
    expect(c.actions.submitCode).not.toHaveBeenCalled();
  });
  it('locks the field while busy and, after a wrong code, keeps it usable with its digits selected', () => {
    const d = dom(), c = context({ ...guest, status: 'sent', busy: true });
    const tab = mountAccountTab(d.root, c.ctx);
    tab.render();
    expect(d.get('account-code').disabled).toBe(true);
    (c.ctx.account as { view: AccountView }).view = { ...guest, status: 'wrong-code', busy: false };
    tab.render();
    expect(d.get('account-code').disabled).toBe(false);
    expect(d.get('account-code-form').hidden).toBe(false);
    expect(d.get('account-code').focus).toHaveBeenCalled();
    expect(d.get('account-code').select).toHaveBeenCalled();
    expect(d.get('account-status').innerHTML).toContain('kdot error');
  });
  it('says what to do when the code is locked or expired', () => {
    for (const lang of ['de', 'en'] as const) {
      setLang(lang);
      for (const status of ['code-locked', 'code-expired'] as const) {
        const d = dom(), c = context({ ...guest, status });
        mountAccountTab(d.root, c.ctx).render();
        expect(d.get('account-status').innerHTML).toContain(t(`account.status.${status}.hint`));
        expect(d.get('account-code-form').hidden).toBe(true);
      }
    }
  });
  it('uses a numeric keyboard and one-time-code autofill', () => {
    const html = loginCodeHtml('x');
    expect(html).toContain('inputmode="numeric"');
    expect(html).toContain('autocomplete="one-time-code"');
  });
});

describe('223 account deletion UI', () => {
  const signedIn = { accountId: 'a', isAdmin: false, email: 'p@example.com', csrfToken: 'c' };
  function withDeletion(view: AccountView) {
    const d = dom(), c = context(view);
    const requestDeletion = vi.fn(async () => {}), dismissDeletion = vi.fn(), confirmDeletion = vi.fn(async () => {}), reactivate = vi.fn(async () => {});
    c.ctx.account = { ...c.ctx.account!, view, actions: { ...c.actions, requestDeletion, confirmDeletion, dismissDeletion }, saves: { view: saveView('disabled', { scope: 'a' }), actions: { refresh: async () => {}, select: async () => {}, restore: async () => {}, loadSnapshots: async () => {}, newDevice: async () => {}, playAsGuest: async () => {}, reactivate } } };
    const tab = mountAccountTab(d.root, c.ctx);
    return { d, c, tab, requestDeletion, dismissDeletion, confirmDeletion, reactivate };
  }
  it('requests the email from the box behind the link and confirms only from the final stage', () => {
    const x = withDeletion({ ...guest, session: signedIn, deletionStatus: 'idle' });
    x.tab.render();
    expect(x.d.get('account-del-box').hidden).toBe(true);
    x.d.get('account-del').fire('click');
    expect(x.d.get('account-del-box').hidden).toBe(false);
    expect(x.d.get('account-del-go').textContent).toBe('E-Mail anfordern');
    x.d.get('account-del-go').fire('click');
    expect(x.requestDeletion).toHaveBeenCalledOnce(); expect(x.confirmDeletion).not.toHaveBeenCalled();
    expect(x.d.get('account-del-box').hidden, 'the box stays open after the request').toBe(false);
    (x.c.ctx.account as { view: AccountView }).view = { ...x.c.ctx.account!.view, deletionStatus: 'sent' }; x.tab.render();
    expect(x.d.get('account-del-text').textContent).toContain('E-Mail');
    expect(x.d.get('account-del-go').hidden).toBe(true);
    expect(x.d.get('account-del-cancel').textContent).toBe('Ausblenden');
  });
  it('opens the final stage without a click when a deletion token arrives and runs the confirm flow', () => {
    const x = withDeletion({ ...guest, session: signedIn, deletionStatus: 'idle' });
    x.tab.render(); expect(x.d.get('account-del-box').hidden).toBe(true);
    (x.c.ctx.account as { view: AccountView }).view = { ...x.c.ctx.account!.view, pendingDeletion: true }; x.tab.render();
    expect(x.confirmDeletion).not.toHaveBeenCalled();
    expect(x.d.get('account-del-box').hidden).toBe(false);
    expect(x.d.get('account-del-go').textContent).toBe('Endgültig löschen');
    x.d.get('account-del-go').fire('click'); expect(x.confirmDeletion).toHaveBeenCalledOnce();
    x.d.press({ action: 'reactivate' }); expect(x.reactivate).toHaveBeenCalledOnce();
  });
  it('cancel collapses the box and brings the link back', () => {
    const x = withDeletion({ ...guest, session: signedIn, deletionStatus: 'idle' });
    x.tab.render(); x.d.get('account-del').fire('click'); x.d.get('account-del-cancel').fire('click');
    expect(x.d.get('account-del-box').hidden).toBe(true); expect(x.d.get('account-del').hidden).toBe(false);
    x.tab.render(); expect(x.d.get('account-del-box').hidden, 'a render keeps the closed box closed').toBe(true);
  });
  it.each(['error', 'unavailable', 'rate-limited'] as const)('%s stage offers a retry and an Ausblenden that dismisses the failure', status => {
    const x = withDeletion({ ...guest, session: signedIn, deletionStatus: status });
    x.tab.render();
    expect(x.d.get('account-del-box').hidden).toBe(false);
    expect(x.d.get('account-del-cancel').hidden).toBe(false);
    expect(x.d.get('account-del-cancel').textContent).toBe('Ausblenden');
    expect(x.d.get('account-del-go').hidden).toBe(false);
    x.d.get('account-del-go').fire('click');
    expect(x.requestDeletion).toHaveBeenCalledOnce();
    x.d.get('account-del-cancel').fire('click');
    expect(x.dismissDeletion).toHaveBeenCalledOnce();
  });
  it('deleted stage keeps no button', () => {
    const x = withDeletion({ ...guest, deletionStatus: 'deleted' });
    x.tab.render();
    expect(x.d.get('account-del-go').hidden).toBe(true); expect(x.d.get('account-del-cancel').hidden).toBe(true);
  });
  it('requires an authenticated session for the final button even with a deletion token', () => {
    const x = withDeletion({ ...guest, pendingDeletion: true, deletionStatus: 'error' });
    x.tab.render();
    expect(x.d.get('account-del-go').disabled).toBe(true);
    expect(x.d.get('account-del-text').textContent).toContain('Löschung nicht bestätigt');
  });
  it('hides the whole deletion block when signed out with idle deletion status', () => {
    const x = withDeletion({ ...guest, deletionStatus: 'idle' });
    x.tab.render();
    expect(x.d.get('account-deletion').hidden).toBe(true);
  });
});

describe('223 accountDeleteModel', () => {
  const session = { accountId: 'a', isAdmin: false, email: 'p@example.com', csrfToken: 'c' };
  const view = (v: Partial<AccountView>): AccountView => ({ ...guest, ...v });
  it.each([
    // [view, opened, visible, open, stage, goLabel]
    [{}, false, false, false, 'request', 'E-Mail anfordern'],
    [{ session }, false, true, false, 'request', 'E-Mail anfordern'],
    [{ session }, true, true, true, 'request', 'E-Mail anfordern'],
    [{ session, deletionStatus: 'sent' }, false, true, true, 'sent', null],
    [{ session, deletionStatus: 'sent' }, true, true, true, 'sent', null],
    [{ session, pendingDeletion: true }, false, true, true, 'final', 'Endgültig löschen'],
    [{ pendingDeletion: true, deletionStatus: 'error' }, false, true, true, 'final', 'Endgültig löschen'],
    [{ session, deletionStatus: 'error' }, false, true, true, 'error', 'E-Mail anfordern'],
    [{ session, deletionStatus: 'unavailable' }, false, true, true, 'error', 'E-Mail anfordern'],
    [{ session, deletionStatus: 'rate-limited' }, false, true, true, 'error', 'E-Mail anfordern'],
    [{ deletionStatus: 'deleted' }, false, true, true, 'deleted', null],
    [{ deletionStatus: 'idle' }, true, false, true, 'request', 'E-Mail anfordern'],
  ] as const)('%j opened=%s', (v, opened, visible, open, stage, goLabel) => {
    const m = accountDeleteModel(view(v as Partial<AccountView>), opened);
    expect({ visible: m.visible, open: m.open, stage: m.stage, goLabel: m.goLabel }).toEqual({ visible, open, stage, goLabel });
    expect(m.text.length).toBeGreaterThan(0);
  });
});


describe('223 localized snapshot labels', () => {
  it('translates generated sources and emits the revision once while preserving unknown-name fallback', () => {
    expect(snapshotTitle({ name: 'device before revision 3', revision: 3 })).toBe('Bisherige Geräte-Cloud-Sicherung · vor Stand 3');
    setLang('en');
    expect(snapshotTitle({ name: 'account before revision 4', revision: 4 })).toBe('In the account · before revision 4');
    expect(snapshotTitle({ name: '<custom>', revision: 7 })).toBe('<custom> · revision 7');
  });
});

