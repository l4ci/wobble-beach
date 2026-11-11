import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountOnboarding, type OnboardingPorts } from '../../../src/ui/screens/onboarding';
import { fakeDom } from './fake-dom';
import { t } from '../../../src/i18n';
import type { AccountSaveCandidate, AccountSaveView, AccountView } from '../../../src/ui/contracts/account';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n: () => {} }));
vi.mock('../../../src/ui/components/chips', () => ({ chips: () => {} }));
vi.mock('../../../src/ui/components/input-selection', () => ({ inputSelectionChips: () => {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: () => {} }));
vi.mock('../../../src/ui/screens/profile', () => ({ renderCountrySelect: () => {} }));

/** Only the members `OnboardingPorts` declares. */
function ports(account?: OnboardingPorts['account']) {
  const createFromDraft = vi.fn(() => ({ name: 'Zed' })), show = vi.fn(), refreshButton = vi.fn(), render = vi.fn(), setLanguage = vi.fn();
  const ctx = {
    hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: false, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
    router: { show }, actions: { requestTilt: vi.fn(), setLanguage }, profileActions: { createFromDraft, refreshButton },
    query: { tiltDenied: false }, screens: { mainMenu: { render } }, account,
  } as unknown as OnboardingPorts;
  return { ctx, createFromDraft, show, refreshButton, render, setLanguage };
}

/** The welcome language `<select>` takes its options through `add`, which the generic double lacks. */
function withLanguageSelect(d: ReturnType<typeof fakeDom>) { Object.assign(d.get('ob-lang'), { add: vi.fn() }); }

afterEach(() => vi.unstubAllGlobals());

describe('onboarding mount', () => {
  it('mounts with its create button and opens a draft on render', () => {
    vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
    const d = fakeDom(), p = ports();
    withLanguageSelect(d);
    const screen = mountOnboarding(d.root, p.ctx);
    expect(typeof screen.def.primary).toBe('function');
    expect(d.get('ob-go')).toBeDefined();
    expect(screen.previewColor).toBeNull();
    screen.render();
    expect(screen.previewColor).toBe('Orange');
  });
  it('creates the profile from the trimmed draft name and returns to the main menu', () => {
    vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
    const d = fakeDom(), p = ports();
    withLanguageSelect(d);
    const screen = mountOnboarding(d.root, p.ctx);
    screen.render();
    d.get('ob-name').fire('input', { target: { value: '  Zed  ' } });
    d.get('ob-go').fire('click');
    expect(p.createFromDraft).toHaveBeenCalledWith(expect.objectContaining({ name: 'Zed', color: 'Orange', country: 'DE' }));
    expect(p.show).toHaveBeenCalledWith('m-step1');
    expect(p.refreshButton).toHaveBeenCalledOnce();
    expect(p.render).toHaveBeenCalledOnce();
    expect(screen.previewColor).toBeNull();
  });

  describe('start screen', () => {
    function mounted(account?: OnboardingPorts['account']) {
      vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
      const d = fakeDom(), p = ports(account);
      withLanguageSelect(d);
      const screen = mountOnboarding(d.root, p.ctx);
      const flags = () => ({ start: d.get('ob-start').hidden, profile: d.get('ob-profile').hidden, login: d.get('ob-loginview').hidden });
      return { d, p, screen, flags };
    }
    const email = (d: ReturnType<typeof fakeDom>, value: string, valid = true) => Object.assign(d.get('ob-email'), { value, checkValidity: () => valid });
    const submit = (d: ReturnType<typeof fakeDom>) => { const preventDefault = vi.fn(); d.get('ob-login-form').fire('submit', { preventDefault }); return preventDefault; };

    it('offers both choices and opens the profile form from "New here"', () => {
      const { d, flags } = mounted();
      d.get('ob-new').fire('click');
      expect(flags()).toEqual({ start: true, profile: false, login: true });
    });
    it('names the dialog by the logo heading on the start view and by the title elsewhere', () => {
      const { d, screen } = mounted();
      const card = Object.assign(d.get('m-onboard'), { setAttribute: vi.fn() });
      screen.render();
      expect(card.setAttribute).toHaveBeenLastCalledWith('aria-labelledby', 'ob-heading');
      d.get('ob-new').fire('click');
      expect(card.setAttribute).toHaveBeenLastCalledWith('aria-labelledby', 'm-title');
    });
    it('opens the login view from the login choice', () => {
      const { d, flags } = mounted();
      d.get('ob-login').fire('click');
      expect(flags()).toEqual({ start: true, profile: true, login: false });
    });
    it('returns to the start view from the profile form and from the login view', () => {
      const { d, flags } = mounted();
      d.get('ob-new').fire('click'); d.get('ob-back').fire('click');
      expect(flags()).toEqual({ start: false, profile: true, login: true });
      d.get('ob-login').fire('click'); d.get('ob-login-back').fire('click');
      expect(flags()).toEqual({ start: false, profile: true, login: true });
    });
    it('shows the check-your-mail state after a sent link, with the typed address and Back', async () => {
      const account = { view: { status: 'idle' as 'idle' | 'sent' | 'error', session: null }, actions: { requestLink: vi.fn(async () => { account.view.status = 'sent'; }), submitCode: vi.fn(async () => {}) } };
      const { d } = mounted(account);
      d.get('ob-login').fire('click');
      email(d, '  me@example.com ');
      expect(submit(d)).toHaveBeenCalled();
      await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
      expect(account.actions.requestLink).toHaveBeenCalledWith('me@example.com');
      expect(d.get('ob-login-form').hidden).toBe(true);
      expect(d.get('ob-mail-text').textContent).toContain('me@example.com');
      d.get('ob-login-back').fire('click');
      expect(d.get('ob-login-form').hidden).toBe(false);
      expect(d.get('ob-mail').hidden).toBe(true);
    });
    it('does not send an invalid address', () => {
      const account = { view: { status: 'idle' as const, session: null }, actions: { requestLink: vi.fn(async () => {}), submitCode: vi.fn(async () => {}) } };
      const { d } = mounted(account);
      d.get('ob-login').fire('click');
      email(d, 'nope', false);
      submit(d);
      expect(account.actions.requestLink).not.toHaveBeenCalled();
    });
    it('keeps the form and names the problem when the link was not sent', async () => {
      const account = { view: { status: 'rate-limited' as const, session: null }, actions: { requestLink: vi.fn(async () => {}), submitCode: vi.fn(async () => {}) } };
      const { d } = mounted(account);
      d.get('ob-new').fire('click'); // the double starts with every node visible; this runs the reset a real mount gets from its markup
      d.get('ob-login').fire('click');
      email(d, 'me@example.com');
      submit(d);
      await vi.waitFor(() => expect(d.get('ob-login-status').textContent).not.toBe(''));
      expect(d.get('ob-login-form').hidden).toBe(false);
      expect(d.get('ob-mail').hidden).toBe(true);
    });
    describe('sign-in code', () => {
      type Status = AccountView['status'];
      const profileDoc = (name = 'Ann') => ({ key: 'profile:1', body: { name }, updatedAt: 1 });
      function sentLogin(opts: { code?: Status; session?: boolean; saves?: { status: AccountSaveView['status']; candidates?: AccountSaveCandidate[]; after?: AccountSaveView['status'] } } = {}) {
        const view = { status: 'idle' as Status, session: null as AccountView['session'] };
        const saves = opts.saves && { view: { status: opts.saves.status, candidates: opts.saves.candidates ?? [] } as { status: AccountSaveView['status']; candidates: AccountSaveCandidate[] },
          actions: { newDevice: vi.fn(async () => { saves!.view.status = 'choose'; }), select: vi.fn(async () => { saves!.view.status = opts.saves!.after ?? 'ready'; }) } };
        const account = { view, saves, open: vi.fn(),
          actions: { requestLink: vi.fn(async () => { view.status = 'sent'; }),
            submitCode: vi.fn(async () => { view.status = opts.code ?? 'idle'; if (opts.session) view.session = { accountId: 'a', isAdmin: false, csrfToken: 'c' }; }) } };
        const m = mounted(account as unknown as OnboardingPorts['account']);
        m.d.get('ob-login').fire('click'); email(m.d, 'me@example.com'); submit(m.d);
        return { ...m, account, view, saves };
      }
      const enter = (d: ReturnType<typeof fakeDom>, value: string) => { d.get('ob-code').value = value; d.get('ob-code-form').fire('submit', { preventDefault() {} }); };
      it('shows the code field next to the mail text', async () => {
        const { d } = sentLogin();
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        expect(d.get('ob-code-form').hidden).toBe(false);
        expect(d.get('ob-mail-text').textContent).toContain('me@example.com');
      });
      it('sends the typed digits as they are and does not send an empty field', async () => {
        const { d, account } = sentLogin({ code: 'wrong-code' });
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        enter(d, '  ');
        expect(account.actions.submitCode).not.toHaveBeenCalled();
        enter(d, '123-456');
        expect(account.actions.submitCode).toHaveBeenCalledWith('123-456');
      });
      it('names a wrong code and leaves the field usable and selected', async () => {
        const { d } = sentLogin({ code: 'wrong-code' });
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        const field = d.get('ob-code'); const select = vi.spyOn(field, 'select');
        enter(d, '000000');
        await vi.waitFor(() => expect(d.get('ob-login-status').textContent).toContain(t('account.status.wrong-code')));
        expect(d.get('ob-mail').hidden).toBe(false);
        expect(field.disabled).toBe(false);
        expect(select).toHaveBeenCalled();
      });
      it.each(['code-locked', 'code-expired'] as const)('says to request a new mail after %s and returns to the e-mail form', async status => {
        const { d } = sentLogin({ code: status });
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        enter(d, '000000');
        await vi.waitFor(() => expect(d.get('ob-login-form').hidden).toBe(false));
        expect(d.get('ob-mail').hidden).toBe(true);
        expect(d.get('ob-login-status').textContent).toContain(t(`account.status.${status}.hint`));
      });
      it('names a rate limit and an unavailable service', async () => {
        for (const status of ['rate-limited', 'unavailable'] as const) {
          const { d } = sentLogin({ code: status });
          await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
          enter(d, '000000');
          await vi.waitFor(() => expect(d.get('ob-login-status').textContent).toContain(t(`account.status.${status}`)));
          expect(d.get('ob-mail').hidden).toBe(false);
        }
      });
      it('loads the account profile after a good code without showing the profile form', async () => {
        const account = [{ source: 'account' as const, collection: [profileDoc()] }], local = [{ source: 'local' as const, collection: [] }, { source: 'device' as const, collection: [] }];
        const { d, saves, account: a, flags } = sentLogin({ session: true, saves: { status: 'device-bound', candidates: [...local, ...account] } });
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        enter(d, '123456');
        await vi.waitFor(() => expect(saves!.actions.select).toHaveBeenCalledWith('account'));
        expect(saves!.actions.newDevice).toHaveBeenCalledOnce();
        expect(a.open).not.toHaveBeenCalled();
        expect(flags().profile).toBe(true);
      });
      it('opens the account tab when no saved profile is clear to pick', async () => {
        for (const candidates of [[{ source: 'local' as const, collection: [] }, { source: 'account' as const, collection: [] }],
          [{ source: 'local' as const, collection: [profileDoc('Local')] }, { source: 'account' as const, collection: [profileDoc()] }]]) {
          const { d, saves, account: a } = sentLogin({ session: true, saves: { status: 'choose', candidates } });
          await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
          enter(d, '123456');
          await vi.waitFor(() => expect(a.open).toHaveBeenCalledOnce());
          expect(saves!.actions.select).not.toHaveBeenCalled();
        }
      });
      it('falls back to the account tab when selecting the account save fails', async () => {
        const candidates = [{ source: 'local' as const, collection: [] }, { source: 'account' as const, collection: [profileDoc()] }];
        const { d, account: a } = sentLogin({ session: true, saves: { status: 'choose', candidates, after: 'error' } });
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        enter(d, '123456');
        await vi.waitFor(() => expect(a.open).toHaveBeenCalledOnce());
      });
    });
    it('creating the profile returns the card to the start view for the next visit', () => {
      const { d, screen, flags } = mounted();
      screen.render();
      d.get('ob-new').fire('click');
      d.get('ob-go').fire('click');
      expect(flags()).toEqual({ start: false, profile: true, login: true });
    });
  });
});
