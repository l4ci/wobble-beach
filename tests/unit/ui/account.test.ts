import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountModel, mountAccount, snapshotTitle } from '../../../src/ui/screens/account';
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
      insertAdjacentHTML: insert, append() {}, replaceChildren() {}, setAttribute() {},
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
  it('reads the session when shown, and confirms only after the user presses the confirm button', () => {
    const d = dom(); const c = context({ ...guest, pendingConfirmation: true }); const back = vi.fn();
    const screen = mountAccount(d.root, c.ctx, back);
    expect(c.actions.confirm).not.toHaveBeenCalled();
    screen.show();
    expect(c.router.show).toHaveBeenCalledWith('m-account');
    expect(c.actions.refresh).toHaveBeenCalledOnce();
    expect(c.actions.confirm).not.toHaveBeenCalled();
    expect(d.get('account-confirmation').hidden).toBe(false);
    d.get('account-confirm').fire('click'); expect(c.actions.confirm).toHaveBeenCalledOnce();
    d.get('account-back').fire('click'); expect(back).toHaveBeenCalledOnce();
    expect(backStep('m-account', false)).toEqual({ click: 'account-back' });
  });
  it('validates email before requesting a link and clears submitted email from the card', () => {
    const d = dom(); const c = context(); mountAccount(d.root, c.ctx, () => {});
    const email = d.get('account-email'); email.value = 'bad'; email.valid = false;
    d.get('account-form').fire('submit'); expect(c.actions.requestLink).not.toHaveBeenCalled();
    email.value = 'a@example.com'; email.valid = true;
    d.get('account-form').fire('submit'); expect(c.actions.requestLink).toHaveBeenCalledWith('a@example.com');
    expect(email.value).toBe('');
  });
  it('locks mutations during requests and keeps guest/back navigation available', () => {
    const d = dom(); const c = context({ ...guest, busy: true }); const back = vi.fn();
    mountAccount(d.root, c.ctx, back).render();
    for (const id of ['account-email', 'account-send', 'account-confirm', 'account-logout']) expect(d.get(id).disabled).toBe(true);
    expect(d.get('account-back').disabled).toBe(false);
    d.get('account-back').fire('click'); expect(back).toHaveBeenCalledOnce();
  });
  it('renders server identity as text and provides sign out without save operations', () => {
    const d = dom(); const c = context({ ...guest, session: { accountId: '<b>server-id</b>', isAdmin: true, email: 'p@example.com', csrfToken: 'secret' } });
    mountAccount(d.root, c.ctx, () => {}).render();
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
      mountAccount(d.root, c.ctx, () => {}).render();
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
    mountAccount(d.root, c.ctx, () => {}).render();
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
    mountAccount(d.root, c.ctx, () => {}).render();
    for (const id of ['account-save-refresh', 'account-new-device', 'account-play-guest', 'account-snapshots-open']) expect(d.get(id).disabled).toBe(true);
    expect(d.get('account-back').disabled).toBe(false);
  });
});

describe('223 account deletion UI', () => {
  it('offers a separate email request and a final destructive confirmation without confirming on render', () => {
    const d = dom(), c = context({ ...guest, session: { accountId: 'a', isAdmin: false, email: 'p@example.com', csrfToken: 'c' }, pendingDeletion: true, deletionStatus: 'idle' });
    const requestDeletion = vi.fn(async () => {}), confirmDeletion = vi.fn(async () => {}), reactivate = vi.fn(async () => {});
    c.ctx.account = { ...c.ctx.account!, actions: { ...c.actions, requestDeletion, confirmDeletion }, saves: { view: { scope: 'a', epoch: 1, busy: false, status: 'disabled', candidates: [], snapshots: [] }, actions: { refresh: async () => {}, select: async () => {}, restore: async () => {}, loadSnapshots: async () => {}, newDevice: async () => {}, playAsGuest: async () => {}, reactivate } } };
    mountAccount(d.root, c.ctx, () => {}).render();
    expect(confirmDeletion).not.toHaveBeenCalled(); expect(d.get('account-delete-final').hidden).toBe(false);
    d.get('account-delete-link').fire('click'); expect(requestDeletion).toHaveBeenCalledOnce();
    d.get('account-delete-confirm').fire('click'); expect(confirmDeletion).toHaveBeenCalledOnce();
    expect(d.get('account-cloud-reactivate').hidden).toBe(false);
    d.get('account-cloud-reactivate').fire('click'); expect(reactivate).toHaveBeenCalledOnce();
  });
  it('requires an authenticated session for the final button even with a deletion token', () => {
    const d = dom(), c = context({ ...guest, pendingDeletion: true, deletionStatus: 'error' });
    mountAccount(d.root, c.ctx, () => {}).render();
    expect(d.get('account-delete-confirm').disabled).toBe(true);
    expect(d.get('account-delete-status').textContent).toContain('Löschung nicht bestätigt');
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
  mountAccount(d.root, c.ctx, () => {}).render();
  expect(d.get('account-status').textContent).toBe(lang === 'en' ? 'You were signed out. Sign in again.' : 'Du wurdest abgemeldet. Melde dich erneut an.');
  expect(d.get('account-form').hidden).toBe(false);
  expect(d.get('account-logout').hidden).toBe(true);
});
