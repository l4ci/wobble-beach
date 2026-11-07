import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountDeleteModel, accountModel, mountAccountTab, snapshotTitle } from '../../../src/ui/screens/account';
import { mountSettings } from '../../../src/ui/screens/settings';
import { backStep } from '../../../src/ui/menu-nav';
import { setLang } from '../../../src/i18n';
import type { AccountView, UiContext } from '../../../src/ui/context';

// Screen behavior uses the same small DOM seam as other screen unit tests.

const guest: AccountView = { enabled: true, session: null, status: 'idle', pendingConfirmation: false, busy: false };
afterEach(() => { setLang('de'); vi.unstubAllGlobals(); });

function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  function node() {
    const listeners = new Map<string, (event: { preventDefault(): void }) => void>();
    return {
      hidden: true, disabled: false, textContent: '', innerHTML: '', value: '', valid: true, style: {}, id: '',
      addEventListener: (name: string, callback: (event: { preventDefault(): void }) => void) => listeners.set(name, callback),
      fire: (name: string) => listeners.get(name)?.({ preventDefault() {} }),
      checkValidity() { return this.valid; },
      querySelectorAll: () => [], querySelector: () => ({ insertAdjacentHTML: insert }),
      insertAdjacentHTML: insert, append() {}, replaceChildren() {}, setAttribute() {}, focus() {},
    };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  function insert(_position: string, html: string) { for (const match of html.matchAll(/id="([^"]+)"/g)) get(match[1]); }
  vi.stubGlobal('document', { getElementById: get, createElement: node });
  return { get, nodes, root: node() as unknown as HTMLElement };
}

function context(view: AccountView = guest) {
  const actions = { refresh: vi.fn(async () => {}), requestLink: vi.fn(async (_email: string) => {}), confirm: vi.fn(async () => {}), logout: vi.fn(async () => {}) };
  const open = vi.fn();
  const router = { show: vi.fn() };
  return { actions, open, router, ctx: { account: { view, actions, open }, router, session: {}, actions: {} } as unknown as UiContext };
}

describe('223 account card', () => {
  it('does not inject an account entry into settings, with or without the API', () => {
    for (const enabled of [false, true]) {
      const d = dom(); const c = context({ ...guest, enabled });
      mountSettings(d.root, c.ctx);
      expect(d.nodes.has('m-settings-account')).toBe(false);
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
    expect(d.get('account-confirmation').hidden).toBe(false);
    d.get('account-confirm').fire('click'); expect(c.actions.confirm).toHaveBeenCalledOnce();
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
    const d = dom(); const c = context({ ...guest, busy: true });
    mountAccountTab(d.root, c.ctx).render();
    for (const id of ['account-email', 'account-send', 'account-confirm', 'account-logout']) expect(d.get(id).disabled).toBe(true);
  });
  it('renders server identity as text and provides sign out without save operations', () => {
    const d = dom(); const c = context({ ...guest, session: { accountId: '<b>server-id</b>', isAdmin: true, email: 'p@example.com', csrfToken: 'secret' } });
    mountAccountTab(d.root, c.ctx).render();
    expect(d.get('account-identity').textContent).toContain('<b>server-id</b>');
    expect(d.get('account-identity').innerHTML).toBe('');
    expect(d.get('account-form').hidden).toBe(true);
    expect(d.get('account-logout').hidden).toBe(false);
    d.get('account-logout').fire('click'); expect(c.actions.logout).toHaveBeenCalledOnce();
  });
  it.each(['de', 'en'] as const)('shows rejected-link feedback and fresh-link recovery even with a live session in %s', lang => {
    setLang(lang);
    for (const session of [null, { accountId: 'a1', isAdmin: false, email: 'p@example.com', csrfToken: 'c' }]) {
      const d = dom(); const c = context({ ...guest, session, status: 'invalid-link' });
      mountAccountTab(d.root, c.ctx).render();
      expect(d.get('account-status').textContent).toBe(lang === 'en'
        ? 'This sign-in link has expired or was already used. Request a new link.'
        : 'Dieser Anmeldelink ist abgelaufen oder wurde bereits verwendet. Fordere einen neuen Link an.');
      expect(d.get('account-form').hidden).toBe(false);
      expect(d.get('account-confirmation').hidden).toBe(true);
      expect(d.get('account-identity').textContent).toContain(session ? 'a1' : lang === 'en' ? 'guest' : 'Gast');
    }
  });
  it.each(['de', 'en'] as const)('translates status and server role in %s', lang => {
    setLang(lang);
    for (const status of ['sent', 'error', 'unavailable', 'rate-limited'] as const) {
      const model = accountModel({ ...guest, status });
      expect(model.status).not.toContain('account.'); expect(model.status.length).toBeGreaterThan(10);
    }
    expect(accountModel(guest).identity).toBe(lang === 'de' ? 'Du spielst als Gast.' : 'You are playing as a guest.');
    expect(accountModel({ ...guest, session: { accountId: 'a1', isAdmin: true, email: 'p@example.com', csrfToken: 'c' } }).identity).toContain('Admin');
    expect(accountModel({ ...guest, busy: true }).status).toBe(lang === 'de' ? 'Bitte warten …' : 'Please wait …');
  });
});

describe('223 explicit account save choices and recovery UI', () => {
  it('shows progress for every candidate with escaped profile names and stable explicit action hooks', () => {
    const d = dom(), c = context({ ...guest, session: { accountId: 'a', isAdmin: false, email: 'p@example.com', csrfToken: 'c' } });
    const collection = [{ key: 'profile:p', updatedAt: 0, body: { name: '<script>remote</script>' } }, { key: 'stats:p', updatedAt: 0, body: { games: 12, wins: 5, xp: 100 } }];
    const actions = { refresh: vi.fn(async () => {}), select: vi.fn(async () => {}), restore: vi.fn(async () => {}), loadSnapshots: vi.fn(async () => {}), newDevice: vi.fn(async () => {}), playAsGuest: vi.fn(async () => {}) };
    c.ctx.account = { ...c.ctx.account!, saves: { view: { scope: 'a', epoch: 1, busy: false, status: 'conflict', candidates: ['local', 'device', 'account'].map(source => ({ source: source as 'local' | 'device' | 'account', collection })), snapshots: [{ id: 's1', name: 'Before choice', revision: 2, collection }] }, actions } };
    mountAccountTab(d.root, c.ctx).render();
    const html = d.get('account-candidates').innerHTML;
    expect(html).toContain('&lt;script&gt;remote&lt;/script&gt;'); expect(html).not.toContain('<script>');
    for (const source of ['local', 'device', 'account']) expect(html).toContain(`id="account-use-${source}"`);
    expect(html).toContain('12 Spiele'); expect(html).toContain('5 Siege'); expect(html).toContain('100 XP');
    expect(d.get('account-snapshots').innerHTML).toContain('data-restore-id="s1"');
    expect(d.get('account-snapshots').innerHTML).toContain('data-snapshot-id="s1"');
    d.get('account-snapshots-open').fire('click'); expect(actions.loadSnapshots).toHaveBeenCalledOnce();
    d.get('account-new-device').fire('click'); expect(actions.newDevice).toHaveBeenCalledOnce();
    d.get('account-play-guest').fire('click'); expect(actions.playAsGuest).toHaveBeenCalledOnce();
  });
  it('keeps all mutation controls disabled while a collection request is active', () => {
    const d = dom(), c = context();
    c.ctx.account = { ...c.ctx.account!, saves: { view: { scope: 'a', epoch: 1, busy: true, status: 'pending', candidates: [], snapshots: [] }, actions: { refresh: async () => {}, select: async () => {}, restore: async () => {}, loadSnapshots: async () => {}, newDevice: async () => {}, playAsGuest: async () => {} } } };
    mountAccountTab(d.root, c.ctx).render();
    for (const id of ['account-save-refresh', 'account-new-device', 'account-play-guest', 'account-snapshots-open']) expect(d.get(id).disabled).toBe(true);
  });
});

describe('223 account deletion UI', () => {
  const signedIn = { accountId: 'a', isAdmin: false, email: 'p@example.com', csrfToken: 'c' };
  function withDeletion(view: AccountView) {
    const d = dom(), c = context(view);
    const requestDeletion = vi.fn(async () => {}), confirmDeletion = vi.fn(async () => {}), reactivate = vi.fn(async () => {});
    c.ctx.account = { ...c.ctx.account!, view, actions: { ...c.actions, requestDeletion, confirmDeletion }, saves: { view: { scope: 'a', epoch: 1, busy: false, status: 'disabled', candidates: [], snapshots: [] }, actions: { refresh: async () => {}, select: async () => {}, restore: async () => {}, loadSnapshots: async () => {}, newDevice: async () => {}, playAsGuest: async () => {}, reactivate } } };
    const tab = mountAccountTab(d.root, c.ctx);
    return { d, c, tab, requestDeletion, confirmDeletion, reactivate };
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
    expect(x.d.get('account-cloud-reactivate').hidden).toBe(false);
    x.d.get('account-cloud-reactivate').fire('click'); expect(x.reactivate).toHaveBeenCalledOnce();
  });
  it('cancel collapses the box and brings the link back', () => {
    const x = withDeletion({ ...guest, session: signedIn, deletionStatus: 'idle' });
    x.tab.render(); x.d.get('account-del').fire('click'); x.d.get('account-del-cancel').fire('click');
    expect(x.d.get('account-del-box').hidden).toBe(true); expect(x.d.get('account-del').hidden).toBe(false);
    x.tab.render(); expect(x.d.get('account-del-box').hidden, 'a render keeps the closed box closed').toBe(true);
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
    [{ session, deletionStatus: 'error' }, false, true, true, 'error', null],
    [{ session, deletionStatus: 'rate-limited' }, false, true, true, 'error', null],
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

it.each(['en', 'de'] as const)('shows the signed-out notice with the re-login form in %s', lang => {
  setLang(lang);
  const d = dom(); const c = context({ ...guest, status: 'signed-out' });
  mountAccountTab(d.root, c.ctx).render();
  expect(d.get('account-status').textContent).toBe(lang === 'en' ? 'You were signed out. Sign in again.' : 'Du wurdest abgemeldet. Melde dich erneut an.');
  expect(d.get('account-form').hidden).toBe(false);
  expect(d.get('account-logout').hidden).toBe(true);
});
