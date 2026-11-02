import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountModel, mountAccount } from '../../../src/ui/screens/account';
import { mountSettings } from '../../../src/ui/screens/settings';
import { backStep } from '../../../src/ui/menu-nav';
import { setLang } from '../../../src/i18n';
import type { AccountView, UiContext } from '../../../src/ui/context';

describe('223 optional account entry', () => {
  it('settings offers the configured account action', () => {
    const settings = readFileSync('src/ui/screens/settings.ts', 'utf8');
    expect(settings).toContain('m-settings-account');
    expect(settings).toContain('ctx.account');
  });
});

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
  it('opens from settings only when the API is configured, preserving absent-API markup', () => {
    for (const enabled of [false, true]) {
      const d = dom(); const c = context({ ...guest, enabled });
      mountSettings(d.root, c.ctx);
      expect(d.nodes.has('m-settings-account')).toBe(enabled);
      if (enabled) { d.get('m-settings-account').fire('click'); expect(c.open).toHaveBeenCalledOnce(); }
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
    const d = dom(); const c = context({ ...guest, session: { accountId: '<b>server-id</b>', isAdmin: true, csrfToken: 'secret' } });
    mountAccount(d.root, c.ctx, () => {}).render();
    expect(d.get('account-identity').textContent).toContain('<b>server-id</b>');
    expect(d.get('account-identity').innerHTML).toBe('');
    expect(d.get('account-form').hidden).toBe(true);
    expect(d.get('account-logout').hidden).toBe(false);
    d.get('account-logout').fire('click'); expect(c.actions.logout).toHaveBeenCalledOnce();
  });
  it('keeps requesting a fresh link available after an expired confirmation', () => {
    expect(accountModel({ ...guest, pendingConfirmation: true, status: 'error' })).toMatchObject({ showForm: true, showConfirm: true });
  });
  it.each(['de', 'en'] as const)('translates status and server role in %s', lang => {
    setLang(lang);
    for (const status of ['sent', 'error', 'unavailable', 'rate-limited'] as const) {
      const model = accountModel({ ...guest, status });
      expect(model.status).not.toContain('account.'); expect(model.status.length).toBeGreaterThan(10);
    }
    expect(accountModel(guest).identity).toBe(lang === 'de' ? 'Du spielst als Gast.' : 'You are playing as a guest.');
    expect(accountModel({ ...guest, session: { accountId: 'a1', isAdmin: true, csrfToken: 'c' } }).identity).toContain('Admin');
    expect(accountModel({ ...guest, busy: true }).status).toBe(lang === 'de' ? 'Bitte warten …' : 'Please wait …');
  });
});
