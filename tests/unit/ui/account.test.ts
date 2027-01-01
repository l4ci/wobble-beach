import { EMAIL_SAMPLES } from '../../support/email-samples';
import { createAccountService } from '../../../src/app/account-service';
import { memoryAccount, replyOf } from '../app/memory-account';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccountReply } from '../../../src/app/account-request';
import { accountDeleteModel, kontoModel, mountAccount } from '../../../src/ui/screens/account';
import { toast } from '../../../src/ui/components/toast';
import { loginCodeHtml } from '../../../src/ui/components/login-code';
import { mountSettings } from '../../../src/ui/screens/settings';
import { backStep } from '../../../src/ui/menu-nav';
import { setLang, t } from '../../../src/i18n';
import type { AccountSaveView, AccountView } from '../../../src/ui/contracts/account';
import type { BoardView } from '../../../src/ui/contracts/board';
import type { Profile } from '../../../src/config/types';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { AccountPorts, KontoAction } from '../../../src/ui/screens/account';
import type { SettingsPorts } from '../../../src/ui/screens/settings';
// The binding editor has its own tests (settings-bindings.test.ts) and needs a real DOM.
vi.mock('../../../src/ui/screens/settings-bindings', () => ({ mountSettingsBindings: () => ({ render() {}, cancel() {} }) }));

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));

// Screen behavior uses the same small DOM seam as other screen unit tests.

const guest: AccountView = { enabled: true, session: null, status: 'idle', pendingConfirmation: false, busy: false };
const session = { accountId: 'a1', isAdmin: false, email: 'p@example.com', csrfToken: 'c' };
const signedIn: AccountView = { ...guest, session };
afterEach(() => { setLang('de'); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const profile = (name: string, id = 'p1'): Profile => ({ id, name, color: 'Orange', country: 'DE', inventory: [], device: 'mouse', ball: 'ball:logo', ballEquipmentVersion: 2, skin: { id: 'bumps', parts: [] } });

function dom() {
  const d = fakeDom({
    hidden: true,
    extend: () => {
      let html = '';
      return {
        writes: 0, get innerHTML() { return html; }, set innerHTML(v: string) { html = v; this.writes++; },
        checkValidity: () => true, querySelector: () => document.createElement('div'), focus: vi.fn(), select: vi.fn(),
      };
    },
  });
  vi.stubGlobal('MutationObserver', class { observe() {} });   // Settings ends a capture when it is hidden
  const root = d.document.createElement();
  /** Click a delegated control inside the window, described by its data attributes. */
  const press = (dataset: Record<string, string>) => d.get('m-account').fire('click', { target: { closest: () => ({ dataset }) } });
  return { get: d.get, has: d.has, root: root as unknown as HTMLElement, press };
}

const noActions = { refresh: async () => {}, resolve: async () => {}, newDevice: async () => {} };
function saveView(status: AccountSaveView['status'], extra: Partial<AccountSaveView> = {}): AccountSaveView {
  return { scope: 'a1', epoch: 1, busy: false, status, conflict: null, ...extra };
}
function context(view: AccountView = guest, saves?: { view: AccountSaveView; actions?: Record<string, unknown> }) {
  const actions = { refresh: vi.fn(async () => {}), requestLink: vi.fn(async (_email: string) => {}), confirm: vi.fn(async () => {}), submitCode: vi.fn(async (_code: string) => {}), logout: vi.fn(async () => {}) };
  const open = vi.fn();
  const router = { show: vi.fn() }, home = vi.fn();
  const boardView: BoardView = { status: 'off', visibility: 'public', boardProfileId: null, saving: false, countryChangeAt: null };
  const account = { view, actions, open, ...(saves ? { saves: { view: saves.view, actions: { ...noActions, ...saves.actions } } } : {}) };
  return { actions, open, router, home, boardView, ctx: fakePorts<AccountPorts & SettingsPorts>({
    cloud: { account, board: { view: () => boardView }, friends: { view: () => ({ status: 'off', reply: null, pending: [] }) } },
    router, home: { to: home }, session: { profile: null, profiles: [] }, query: { features: { skins: true } }, actions: {},
  }) };
}

// One row per state: identity, form mode, status text, action.
const rows: [string, AccountView, AccountSaveView | undefined, { form: string; text: string | null; action?: string; identity?: string }][] = [
    ['guest', guest, undefined, { form: 'send', text: null, identity: 'Du spielst als Gast.' }],
    ['signed-out', { ...guest, status: 'signed-out' }, undefined, { form: 'send', text: 'account.status.signed-out' }],
    ['sent', { ...guest, status: 'sent' }, undefined, { form: 'resend', text: 'account.status.sent' }],
    ['email', { ...guest, status: 'email' }, undefined, { form: 'send', text: 'account.status.email' }],
    ['error', { ...guest, status: 'error' }, undefined, { form: 'send', text: 'account.status.error' }],
    ['wrong-code keeps the mail form as resend', { ...guest, status: 'wrong-code' }, undefined, { form: 'resend', text: 'account.status.wrong-code' }],
    ['code-locked asks for a new mail', { ...guest, status: 'code-locked' }, undefined, { form: 'send', text: 'account.status.code-locked' }],
    ['code-expired asks for a new mail', { ...guest, status: 'code-expired' }, undefined, { form: 'send', text: 'account.status.code-expired' }],
    ['invalid-link', { ...guest, status: 'invalid-link' }, undefined, { form: 'send', text: 'account.status.invalid-link' }],
    ['wrong-browser', { ...guest, status: 'wrong-browser' }, undefined, { form: 'send', text: 'account.status.wrong-browser' }],
    ['rate-limited', { ...guest, status: 'rate-limited' }, undefined, { form: 'send', text: 'account.status.rate-limited' }],
    ['unavailable', { ...guest, status: 'unavailable' }, undefined, { form: 'send', text: 'account.status.unavailable' }],
    ['cloud-deleted', { ...guest, status: 'cloud-deleted' }, undefined, { form: 'send', text: 'account.status.cloud-deleted' }],
    ['guest, disabled save reads as guest', guest, saveView('disabled', { scope: null }), { form: 'send', text: null }],
    ['pending confirmation', { ...guest, pendingConfirmation: true }, undefined, { form: 'resend', text: 'account.status.pending', action: 'confirm' }],
    ['pending confirmation names the target address', { ...guest, pendingConfirmation: true, pendingAccount: 'p***@example.com' }, undefined, { form: 'resend', text: 'account.status.pending', action: 'confirm' }],
    ['pending confirmation wins over a session', { ...signedIn, pendingConfirmation: true }, saveView('ready'), { form: 'resend', text: 'account.status.pending', action: 'confirm', identity: 'Angemeldet als p@example.com' }],
    ['invalid-link with a session', { ...signedIn, status: 'invalid-link' }, saveView('ready'), { form: 'resend', text: 'account.status.invalid-link' }],
    ['conflict', signedIn, saveView('conflict'), { form: 'hidden', text: 'account.status.conflict', action: 'resolve' }],
    ['device-bound', signedIn, saveView('device-bound'), { form: 'hidden', text: 'account.status.device-bound', action: 'connect' }],
    ['disabled', signedIn, saveView('disabled'), { form: 'hidden', text: 'account.status.disabled', action: 'reactivate' }],
    ['paused', signedIn, saveView('paused'), { form: 'hidden', text: 'account.status.paused', action: 'refresh' }],
    ['error', signedIn, saveView('error'), { form: 'hidden', text: 'account.status.saveError', action: 'refresh' }],
    ['rate-limited', signedIn, saveView('rate-limited'), { form: 'hidden', text: 'account.status.saveRateLimited', action: 'refresh' }],
    ['local-error', signedIn, saveView('local-error'), { form: 'hidden', text: 'account.status.local-error', action: 'refresh' }],
    ['ready', signedIn, saveView('ready'), { form: 'hidden', text: 'account.status.synced' }],
    ['pending', signedIn, saveView('pending'), { form: 'hidden', text: 'account.line.saving' }],
    ['a refused save read is not in sync', signedIn, saveView('signed-out'), { form: 'hidden', text: 'account.line.saving' }],
    ['no save view yet is not in sync', signedIn, undefined, { form: 'hidden', text: 'account.line.saving' }],
    ['ready, other scope has no backups', signedIn, saveView('ready', { scope: 'other' }), { form: 'hidden', text: 'account.status.synced' }],
    ['admin without email never shows the id', { ...guest, session: { ...session, email: undefined, isAdmin: true } }, saveView('ready'), { form: 'hidden', text: 'account.status.synced', identity: 'Angemeldet · Admin' }],
];
it('1002 a refused logout explains the pending choice and keeps Resolve available', () => {
  const d = dom(), c = context({ ...signedIn, status: 'save-choice-pending' }, { view: saveView('conflict') });
  const handle = mountAccount(d.root, c.ctx); handle.render();
  expect(d.get('account-status').innerHTML).toContain('Wähle zuerst deinen Spielstand');
  expect(d.get('account-status').innerHTML).toContain('data-action="resolve"');
  expect(d.get('account-status').innerHTML).not.toContain(t('account.status.local-error'));
  const resolved = kontoModel({ ...signedIn, status: 'save-choice-pending' }, saveView('ready'));
  expect(resolved.status?.text).toBe('account.status.synced');

});

describe('kontoModel', () => {
  it('shows the normalised own tag only for a tagged session', () => {
    const tagged = { ...signedIn, session: { ...session, tag: 4821 } };
    expect(kontoModel(tagged, undefined, '  Mia  ')).toMatchObject({ tag: 'Mia#4821' });
    expect(kontoModel(signedIn, undefined, 'Mia')).not.toHaveProperty('tag');
    expect(kontoModel(guest, undefined, 'Mia')).not.toHaveProperty('tag');
  });
  it('shows only the number when boardName rejects the name, and keeps # inside a name', () => {
    const tagged = { ...signedIn, session: { ...session, tag: 4821 } };
    expect(kontoModel(tagged, undefined, '   ')).toMatchObject({ tag: '#4821' });
    expect(kontoModel(tagged, undefined, 'Mia#Beach')).toMatchObject({ tag: 'Mia#Beach#4821' });
  });

  it.each(rows)('%s', (_name, view, saves, want) => {
    const model = kontoModel(view, saves);
    expect(model.form).toBe(want.form);
    expect(model.status?.text ?? null).toBe(want.text);
    expect(model.status?.action).toBe(want.action);
    if (want.identity) expect(model.identity).toBe(want.identity);
    expect(model.identity).not.toContain('a1');
    expect(model.showLogout).toBe(!!view.session);
  });
  it('shows the masked target address in the pending-confirmation prompt', () => {
    setLang('en');
    const { status } = kontoModel({ ...guest, pendingConfirmation: true, pendingAccount: 'p***@example.com' }, undefined);
    expect(t(status!.hint!, status!.hintArgs)).toBe('Sign this browser in as p***@example.com.');
  });
  it('has a translated text for every status in both languages', () => {
    for (const lang of ['de', 'en'] as const) {
      setLang(lang);
      for (const [, view, saves] of rows) {
        const { status } = kontoModel(view, saves);
        if (!status) continue;
        expect(t(status.text)).not.toBe(status.text);
        if (status.hint) expect(t(status.hint)).not.toBe(status.hint);
      }
    }
  });
});

describe('account window render', () => {
  it('renders the tag as text and hides and clears it after sign-out or an older session reply', () => {
    const d = dom(), c = context({ ...signedIn, session: { ...session, tag: 4821 } });
    c.ctx.session.profile = profile('<Mia>');
    const tab = mountAccount(d.root, c.ctx);
    tab.render();
    expect(d.get('account-tag').hidden).toBe(false);
    expect(d.get('account-tag-value').textContent).toBe('<Mia>#4821');
    expect(d.get('account-tag-value').innerHTML).toBe('');
    for (const view of [signedIn, guest]) {
      c.ctx.cloud!.account = { ...c.ctx.cloud!.account, view }; tab.render();
      expect(d.get('account-tag').hidden).toBe(true);
      expect(d.get('account-tag-value').textContent).toBe('');
    }
  });
  it('copies the current full tag and confirms success', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const d = dom(), c = context({ ...signedIn, session: { ...session, tag: 4821 } });
    c.ctx.session.profile = profile('Mia');
    const tab = mountAccount(d.root, c.ctx); tab.render();
    c.ctx.session.profile = profile('Mia#Beach'); tab.render();
    d.get('account-tag-copy').fire('click');
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(t('account.tag.copied')));
    expect(writeText).toHaveBeenCalledExactlyOnceWith('Mia#Beach#4821');
  });
  it.each(['missing', 'denied'])('reports clipboard %s without claiming success', async mode => {
    const writeText = vi.fn(async () => { throw new Error('denied'); });
    vi.stubGlobal('navigator', mode === 'missing' ? {} : { clipboard: { writeText } });
    const d = dom(), c = context({ ...signedIn, session: { ...session, tag: 4821 } });
    c.ctx.session.profile = profile('Mia');
    mountAccount(d.root, c.ctx).render();
    d.get('account-tag-copy').fire('click');
    await vi.waitFor(() => expect(toast).toHaveBeenCalledExactlyOnceWith(t('account.tag.copyFailed')));
  });

  it('does not inject an account entry into settings, with or without the API', () => {
    for (const enabled of [false, true]) {
      const d = dom(); const c = context({ ...guest, enabled });
      mountSettings(d.root, c.ctx);
      expect(d.has('m-settings-account')).toBe(false);
    }
  });
  it('shows exactly one action button where the state names one, and none otherwise', () => {
    for (const [name, view, saves, want] of rows) {
      const d = dom(); const c = context(view, saves ? { view: saves } : undefined);
      mountAccount(d.root, c.ctx).render();
      const html = d.get('account-status').innerHTML;
      expect(html.match(/data-action=/g)?.length ?? 0, name).toBe(want.action ? 1 : 0);
    }
  });
  it('reads the session when the window opens, and confirms only after the user presses the confirm button', () => {
    const d = dom(); const c = context({ ...guest, pendingConfirmation: true });
    const tab = mountAccount(d.root, c.ctx);
    expect(c.actions.confirm).not.toHaveBeenCalled();
    tab.show();
    expect(c.router.show).toHaveBeenCalledExactlyOnceWith('m-account');
    expect(c.actions.refresh).toHaveBeenCalledOnce();
    expect(c.actions.confirm).not.toHaveBeenCalled();
    expect(d.get('account-status').innerHTML).toContain('data-action="confirm"');
    expect(d.get('account-send').textContent).toBe('Link erneut senden');
    d.press({ action: 'confirm' }); expect(c.actions.confirm).toHaveBeenCalledOnce();
    expect(backStep('m-account', false)).toEqual({ click: 'ac-back' });
    d.get('ac-back').click(); expect(c.home).toHaveBeenCalledExactlyOnceWith('m-step1');
  });
  it.each(EMAIL_SAMPLES)('uses the server address rule for %s and keeps rejected input', (raw, expected) => {
    const d = dom(), c = context();
    const tab = mountAccount(d.root, c.ctx); tab.render();
    const email = d.get('account-email'); email.value = raw;
    d.get('account-form').fire('submit', { preventDefault() {} });
    if (expected === null) {
      expect(c.actions.requestLink).not.toHaveBeenCalled();
      expect(d.get('account-status').innerHTML).toContain(t('account.status.email'));
      expect(email.value).toBe(raw);
    } else expect(c.actions.requestLink).toHaveBeenCalledWith(raw);
  });
  it('keeps the input after a server email rejection, then clears it only after a successful retry', async () => {
    const d = dom(), c = context();
    const replies = [replyOf(400, { error: 'email' }), replyOf(202, { status: 'sent' })];
    const mem = memoryAccount(() => replies.shift()!);
    const service = createAccountService({ requests: mem.for, changed: () => tab.render() });
    c.ctx.cloud!.account = { ...c.ctx.cloud!.account, view: service.view, actions: service };
    const tab = mountAccount(d.root, c.ctx); tab.render();
    const email = d.get('account-email'); email.value = 'player@example.com';
    d.get('account-form').fire('submit', { preventDefault() {} });
    expect(email.value).toBe('player@example.com');
    await vi.waitFor(() => expect(service.view.status).toBe('email'));
    expect(d.get('account-status').innerHTML).toContain(t('account.status.email'));
    expect(email.value).toBe('player@example.com');
    d.get('account-form').fire('submit', { preventDefault() {} });
    await vi.waitFor(() => expect(email.value).toBe(''));
    expect(service.view.status).toBe('sent');
    expect(mem.requests).toHaveLength(2);
  });
  it('locks mutations during requests', () => {
    const d = dom(); const c = context({ ...guest, busy: true, pendingConfirmation: true });
    mountAccount(d.root, c.ctx).render();
    for (const id of ['account-email', 'account-send', 'account-logout']) expect(d.get(id).disabled).toBe(true);
    expect(d.get('account-status').innerHTML).toContain('disabled');
  });
  it('renders server identity as text and provides sign out', () => {
    const d = dom(); const c = context({ ...guest, session: { accountId: '<b>server-id</b>', isAdmin: true, email: '<i>p@example.com</i>', csrfToken: 'secret' } }, { view: saveView('ready', { scope: '<b>server-id</b>' }) });
    mountAccount(d.root, c.ctx).render();
    expect(d.get('account-identity').innerHTML).toBe('<small>Angemeldet als </small><b>&lt;i&gt;p@example.com&lt;/i&gt;</b> · Admin');
    expect(d.get('account-form').hidden).toBe(true);
    expect(d.get('account-logout').hidden).toBe(false);
    d.get('account-logout').fire('click'); expect(c.actions.logout).toHaveBeenCalledOnce();
  });
  it.each(['de', 'en'] as const)('shows rejected-link feedback and fresh-link recovery even with a live session in %s', lang => {
    setLang(lang);
    for (const view of [{ ...guest, status: 'invalid-link' as const }, { ...signedIn, status: 'invalid-link' as const }]) {
      const d = dom(); const c = context(view, view.session ? { view: saveView('ready') } : undefined);
      mountAccount(d.root, c.ctx).render();
      expect(d.get('account-status').innerHTML).toContain(lang === 'en'
        ? 'The link has expired or was already used. Request a new link.'
        : 'Der Link ist abgelaufen oder wurde bereits verwendet. Fordere einen neuen Link an.');
      expect(d.get('account-form').hidden).toBe(false);
      expect(d.get('account-status').innerHTML).not.toContain('data-action');
    }
  });
  it('shows the signed-out notice with the re-login form', () => {
    const d = dom(); const c = context({ ...guest, status: 'signed-out' });
    mountAccount(d.root, c.ctx).render();
    expect(d.get('account-status').innerHTML).toContain('Abgemeldet · Gaststand aktiv');
    expect(d.get('account-form').hidden).toBe(false);
    expect(d.get('account-logout').hidden).toBe(true);
  });
  it('announces the status line only when its text changes', () => {
    const d = dom(); const c = context(signedIn, { view: saveView('paused') });
    const tab = mountAccount(d.root, c.ctx);
    const live = d.get('account-status');
    tab.render(); expect(live.writes).toBe(1); expect(live.getAttribute('aria-live')).toBe('polite');
    tab.render(); expect(live.writes).toBe(1);
    // Same text, different button state: rewritten silently.
    (c.ctx.cloud!.account as { view: AccountView }).view = { ...signedIn, busy: true };
    tab.render(); expect(live.writes).toBe(2); expect(live.getAttribute('aria-live')).toBe('off');
    // New text: announced.
    (c.ctx.cloud!.account as { saves: { view: AccountSaveView } }).saves.view = saveView('error');
    tab.render(); expect(live.writes).toBe(3); expect(live.getAttribute('aria-live')).toBe('polite');
  });
});

describe('account window sections (#2888)', () => {
  it('shows a picture to a guest who has a mail to send and to a signed-in player, not over a waiting link', () => {
    const hero = (view: AccountView, saves?: AccountSaveView) => {
      const d = dom(), c = context(view, saves ? { view: saves } : undefined);
      c.ctx.session.profile = profile('Mia');
      mountAccount(d.root, c.ctx).render();
      return !d.get('account-hero').hidden;
    };
    expect(hero(guest)).toBe(true);
    expect(hero({ ...guest, status: 'sent' })).toBe(false);
    expect(hero({ ...guest, pendingConfirmation: true })).toBe(false);
    expect(hero(signedIn, saveView('ready'))).toBe(true);
    expect(hero({ ...signedIn, pendingConfirmation: true }, saveView('ready'))).toBe(false);
  });
  const fold = (view: AccountView) => {
    const d = dom(), c = context(view, { view: saveView('ready') });
    mountAccount(d.root, c.ctx).render();
    return { all: !d.get('account-manage').hidden, title: !d.get('account-manage-head').hidden, open: !d.get('account-manage-body').hidden };
  };
  it('keeps "Manage account" closed until a step is under way, then opens it by itself (#3260)', () => {
    expect(fold(signedIn)).toEqual({ all: true, title: true, open: false });
    expect(fold({ ...signedIn, deletionStatus: 'sent' })).toEqual({ all: true, title: true, open: true });
    expect(fold({ ...signedIn, signOutOthers: { stage: 'code', problem: null } })).toEqual({ all: true, title: true, open: true });
  });
  it('shows a guest with a pending deletion the box itself, without a fold line', () => {
    expect(fold({ ...guest, pendingDeletion: true })).toEqual({ all: true, title: false, open: true });
  });
  it('shows nothing of the fold to a guest with nothing to finish', () => {
    expect(fold(guest).all).toBe(false);
  });
  it('an idle guest has no status line and no empty panel; a status brings it back', () => {
    const d = dom(), c = context(guest), tab = mountAccount(d.root, c.ctx);
    tab.render();
    expect(d.get('account-status').hidden).toBe(true);
    expect(d.get('account-state').hidden).toBe(true);
    c.ctx.cloud!.account = { ...c.ctx.cloud!.account, view: { ...guest, status: 'sent' } }; tab.render();
    expect(d.get('account-status').hidden).toBe(false);
    expect(d.get('account-state').hidden).toBe(false);
  });

  /** A signed-in player whose board is ready; the pressed chip is a node of its own. */
  function withBoard() {
    vi.stubGlobal('Option', class {});
    const d = dom(), c = context(signedIn, { view: saveView('ready') }), focus = vi.fn(), scroll = vi.fn();
    Object.assign(c.boardView, { status: 'ready', boardProfileId: 'p1' });
    c.ctx.session.profile = profile('Mia'); c.ctx.session.profiles = [profile('Mia'), profile('Bo', 'p2')];
    Object.assign(d.get('account-vis'), { querySelector: (selector: string) => selector === '[aria-pressed="true"]' ? { focus } : null });
    Object.assign(d.get('l-account-vis'), { scrollIntoView: scroll });
    return { d, c, focus, scroll, tab: mountAccount(d.root, c.ctx) };
  }
  it('Change brings the visibility into view and focuses the pressed choice; a plain opening does not', () => {
    const plain = withBoard();
    plain.tab.show();
    expect(plain.d.get('account-shown').hidden).toBe(false);
    expect(plain.focus).not.toHaveBeenCalled(); expect(plain.scroll).not.toHaveBeenCalled();
    const change = withBoard();
    change.tab.show('visibility');
    expect(change.scroll).toHaveBeenCalledOnce();
    expect(change.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });
  it('a guest who comes for the visibility sees the sign-in, without a jump to a hidden choice', () => {
    const x = withBoard();
    Object.assign(x.c.boardView, { status: 'off' });
    x.tab.show('visibility');
    expect(x.d.get('account-shown').hidden).toBe(true);
    expect(x.scroll).not.toHaveBeenCalled(); expect(x.focus).not.toHaveBeenCalled();
  });
  it('says whether the choice puts the player on the leaderboard', () => {
    const x = withBoard();
    for (const [visibility, key] of [['public', 'listed'], ['friends', 'unlisted'], ['private', 'unlisted']] as const) {
      Object.assign(x.c.boardView, { visibility }); x.tab.render();
      expect(x.d.get('account-vis-note').textContent, visibility).toBe(t(`account.visibility.${key}`));
    }
  });
  it('the tag names the profile the account shows, else the active one', () => {
    const x = withBoard();
    x.c.ctx.cloud!.account = { ...x.c.ctx.cloud!.account, view: { ...signedIn, session: { ...session, tag: 4821 } } };
    x.tab.render(); expect(x.d.get('account-tag-value').textContent).toBe('Mia#4821');
    Object.assign(x.c.boardView, { boardProfileId: 'p2' }); x.tab.render();
    expect(x.d.get('account-tag-value').textContent).toBe('Bo#4821');
    Object.assign(x.c.boardView, { boardProfileId: null }); x.tab.render();
    expect(x.d.get('account-tag-value').textContent).toBe('Mia#4821');
  });
  it('the X and `close` follow the back rules of the app when it gives them', () => {
    const d = dom(), c = context(), close = vi.fn();
    const tab = mountAccount(d.root, c.ctx, close);
    d.get('ac-back').click();
    expect(close).toHaveBeenCalledOnce(); expect(c.home).not.toHaveBeenCalled();
    tab.close(); expect(c.home).toHaveBeenCalledExactlyOnceWith('m-step1');
  });
});

describe('every state has a text and its action', () => {
  // `Record` makes a new status fail the typecheck until it is listed here.
  const ACCOUNT: Record<AccountView['status'], KontoAction | null> = {
    idle: null, 'signed-out': null, sent: null, email: null, error: null, 'invalid-link': null, 'wrong-browser': null, 'wrong-code': null, 'code-locked': null,
    'code-expired': null, unavailable: null, 'rate-limited': null, 'save-choice-pending': 'resolve', 'unsent-changes': null, 'cloud-deleted': null,
  };
  const SAVE: Record<AccountSaveView['status'], KontoAction | null> = {
    disabled: 'reactivate', 'signed-out': null, conflict: 'resolve', ready: null, pending: null, paused: 'refresh', 'device-bound': 'connect',
    'rate-limited': 'refresh', error: 'refresh', 'local-error': 'refresh',
  };
  const shown = (view: AccountView, saves?: AccountSaveView) => {
    const d = dom(), c = context(view, saves ? { view: saves } : undefined);
    mountAccount(d.root, c.ctx).render();
    const html = d.get('account-status').innerHTML;
    return { hidden: d.get('account-status').hidden, text: /<span class="kt">([^<]*)/.exec(html)?.[1] ?? '', action: /data-action="([^"]+)"/.exec(html)?.[1] ?? null };
  };
  it.each(Object.entries(ACCOUNT) as [AccountView['status'], KontoAction | null][])('guest, account status %s', (status, action) => {
    const line = shown({ ...guest, status });
    if (status === 'idle') { expect(line).toEqual({ hidden: true, text: '', action: null }); return; }
    expect(line.hidden).toBe(false);
    expect(line.text).not.toBe(''); expect(line.text).not.toMatch(/^account\./);
    expect(line.action).toBe(action);
  });
  it.each(Object.entries(SAVE) as [AccountSaveView['status'], KontoAction | null][])('signed in, save status %s', (status, action) => {
    const line = shown(signedIn, saveView(status));
    expect(line.hidden).toBe(false);
    expect(line.text).not.toBe(''); expect(line.text).not.toMatch(/^account\./);
    expect(line.action).toBe(action);
  });
});

describe('account conflict action', () => {
  it('reopens the conflict popup from the status line', () => {
    const d = dom(), c = context(signedIn, { view: saveView('conflict') });
    const openConflict = vi.fn();
    (c.ctx.cloud!.account as { openConflict?: () => void }).openConflict = openConflict;
    mountAccount(d.root, c.ctx).render();
    expect(d.get('account-status').innerHTML).toContain('data-action="resolve"');
    d.press({ action: 'resolve' }); expect(openConflict).toHaveBeenCalledOnce();
  });
  it('wires the single action of each state to its handler', () => {
    const newDevice = vi.fn(async () => {}), reactivate = vi.fn(async () => {}), refresh = vi.fn(async () => {});
    const d = dom(), c = context(signedIn, { view: saveView('device-bound'), actions: { newDevice, reactivate, refresh } });
    mountAccount(d.root, c.ctx).render();
    d.press({ action: 'connect' }); expect(newDevice).toHaveBeenCalledOnce();
    d.press({ action: 'reactivate' }); expect(reactivate).toHaveBeenCalledOnce();
    d.press({ action: 'refresh' }); expect(c.actions.refresh).toHaveBeenCalledOnce(); expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('sign-in code field in the account window', () => {
  it.each(['ready', 'conflict', 'error'] as const)('connects after a good code and leaves the resulting %s save state to the normal UI (#2236)', async status => {
    const view = { ...guest, status: 'sent' as AccountView['status'] };
    const saves = saveView('device-bound');
    let finish = (): void => {};
    const newDevice = vi.fn(async () => { Object.assign(saves, { status }); });
    const d = dom(), c = context(view, { view: saves, actions: { newDevice } });
    c.actions.submitCode.mockImplementation(() => new Promise<void>(resolve => {
      finish = () => { Object.assign(view, signedIn); resolve(); };
    }));
    const tab = mountAccount(d.root, c.ctx); tab.render();
    d.get('account-code').value = '123456'; d.get('account-code-form').fire('submit', { preventDefault() {} });
    expect(newDevice).not.toHaveBeenCalled();
    finish();
    await vi.waitFor(() => expect(newDevice).toHaveBeenCalledOnce());
    tab.render();
    expect(d.get('account-status').innerHTML).not.toContain('data-action="connect"');
    expect(d.get('account-status').innerHTML).toContain(t(status === 'ready' ? 'account.status.synced' : status === 'conflict' ? 'account.status.conflict' : 'account.status.saveError'));
  });
  it.each(['wrong-code', 'code-locked', 'code-expired', 'rate-limited', 'unavailable', 'error', 'idle'] as const)('does not connect a device after an unsuccessful code (%s, #2236)', async status => {
    const view = { ...guest, status: 'sent' as AccountView['status'] };
    const newDevice = vi.fn(async () => {});
    const d = dom(), c = context(view, { view: saveView('device-bound'), actions: { newDevice } });
    c.actions.submitCode.mockImplementation(async () => { view.status = status; });
    mountAccount(d.root, c.ctx).render();
    d.get('account-code').value = '000000'; d.get('account-code-form').fire('submit', { preventDefault() {} });
    await c.actions.submitCode.mock.results[0].value;
    expect(newDevice).not.toHaveBeenCalled();
  });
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
    mountAccount(d.root, c.ctx).render();
    expect(d.get('account-code-form').hidden).toBe(false);
    d.get('account-code').value = '123 456';
    d.get('account-code-form').fire('submit', { preventDefault() {} });
    expect(c.actions.submitCode).toHaveBeenCalledWith('123 456');
    const idle = dom(), ci = context(guest); mountAccount(idle.root, ci.ctx).render();
    expect(idle.get('account-code-form').hidden).toBe(true);
  });
  it('does not submit an empty field', () => {
    const d = dom(), c = context({ ...guest, status: 'sent' });
    mountAccount(d.root, c.ctx).render();
    d.get('account-code').value = '  ';
    d.get('account-code-form').fire('submit', { preventDefault() {} });
    expect(c.actions.submitCode).not.toHaveBeenCalled();
  });
  it('locks the field while busy and, after a wrong code, keeps it usable with its digits selected', () => {
    const d = dom(), c = context({ ...guest, status: 'sent', busy: true });
    const tab = mountAccount(d.root, c.ctx);
    tab.render();
    expect(d.get('account-code').disabled).toBe(true);
    (c.ctx.cloud!.account as { view: AccountView }).view = { ...guest, status: 'wrong-code', busy: false };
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
        mountAccount(d.root, c.ctx).render();
        expect(d.get('account-status').innerHTML).toContain(t(`account.status.${status}.hint`));
        expect(d.get('account-code-form').hidden).toBe(true);
      }
    }
  });
  describe('an open mail outlives the session read of the next visit (#2780)', () => {
    /** The window over the real service: session reads find no session, mails go out, codes answer from `codes`. */
    function mailed(codes: AccountReply[] = []) {
      const d = dom(), c = context();
      const mem = memoryAccount(req => req.path === '/account/login' ? replyOf(202, { status: 'sent' }) : req.method === 'POST' ? codes.shift()! : replyOf(401, {}));
      const service = createAccountService({ requests: mem.for, changed: () => tab.render() });
      c.ctx.cloud!.account = { ...c.ctx.cloud!.account, view: service.view, actions: service };
      const tab = mountAccount(d.root, c.ctx);
      const submit = (id: string, field: string, value: string) => { d.get(field).value = value; d.get(id).fire('submit', { preventDefault() {} }); };
      const settled = () => vi.waitFor(() => expect(service.view.busy).toBe(false));
      return { d, service, codes: () => mem.requests.filter(r => r.path === '/account/login/code').map(r => r.body),
        mails: () => mem.requests.filter(r => r.path === '/account/login').map(r => r.body!.email),
        enter: async () => { tab.show(); await settled(); },
        send: async (email: string) => { submit('account-form', 'account-email', email); await settled(); },
        code: async (digits: string) => { submit('account-code-form', 'account-code', digits); await settled(); } };
    }
    it('keeps the code field and its digits, and still takes the code', async () => {
      const x = mailed([replyOf(200, session)]);
      await x.enter(); await x.send('player@example.com');
      x.d.get('account-code').value = '123';
      await x.enter();
      expect(x.d.get('account-code-form').hidden).toBe(false);
      expect(x.d.get('account-code').value).toBe('123');
      await x.code('123456');
      expect(x.codes()).toEqual([{ code: '123456' }]);
      expect(x.service.view).toMatchObject({ status: 'idle', session: { accountId: 'a1' } });
    });
    it('keeps the code field after a wrong code, without taking the focus on the next visit', async () => {
      const x = mailed([replyOf(401, { error: 'wrong-code' })]);
      await x.enter(); await x.send('player@example.com'); await x.code('000000');
      const { focus } = x.d.get('account-code');
      expect(focus).toHaveBeenCalledOnce();
      await x.enter();
      expect(x.d.get('account-code-form').hidden).toBe(false);
      expect(x.d.get('account-status').innerHTML).toContain(t('account.status.wrong-code'));
      expect(focus).toHaveBeenCalledOnce();
    });
    it('keeps the address in the field when the service dropped the resend', async () => {
      const x = mailed();
      await x.enter(); await x.send('player@example.com');
      const { requestLink } = x.service;
      // The session read starts between the click and the service, as while the cloud is put on hold.
      x.service.requestLink = async email => { void x.service.refresh(); return requestLink(email); };
      await x.send('');
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      expect(x.mails()).toEqual(['player@example.com']);
      expect(x.d.get('account-email').value).toBe('player@example.com');
    });
    it('resends to the address of the last mail without a new entry, also after the next visit', async () => {
      const x = mailed();
      await x.enter(); await x.send('first@example.com'); await x.send('player@example.com');
      await x.send('');
      await x.enter(); await x.send('');
      expect(x.mails()).toEqual(['first@example.com', 'player@example.com', 'player@example.com', 'player@example.com']);
      expect(x.d.get('account-status').innerHTML).toContain(t('account.status.sent'));
    });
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
    c.ctx.cloud!.account = { ...c.ctx.cloud!.account, view, actions: { ...c.actions, requestDeletion, confirmDeletion, dismissDeletion }, saves: { view: saveView('disabled', { scope: 'a' }), actions: { refresh: async () => {}, resolve: async () => {}, newDevice: async () => {}, reactivate } } };
    const tab = mountAccount(d.root, c.ctx);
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
    (x.c.ctx.cloud!.account as { view: AccountView }).view = { ...x.c.ctx.cloud!.account.view, deletionStatus: 'sent' }; x.tab.render();
    expect(x.d.get('account-del-text').textContent).toContain('E-Mail');
    expect(x.d.get('account-del-go').hidden).toBe(true);
    expect(x.d.get('account-del-cancel').textContent).toBe('Ausblenden');
  });
  it('opens the final stage without a click when a deletion token arrives and runs the confirm flow', () => {
    const x = withDeletion({ ...guest, session: signedIn, deletionStatus: 'idle' });
    x.tab.render(); expect(x.d.get('account-del-box').hidden).toBe(true);
    (x.c.ctx.cloud!.account as { view: AccountView }).view = { ...x.c.ctx.cloud!.account.view, pendingDeletion: true }; x.tab.render();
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
