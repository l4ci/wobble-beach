import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountOnboarding, type OnboardingPorts } from '../../../src/ui/screens/onboarding';
import { fakeDom } from './fake-dom';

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
      const account = { view: { status: 'idle' as 'idle' | 'sent' | 'error' }, actions: { requestLink: vi.fn(async () => { account.view.status = 'sent'; }) } };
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
      const account = { view: { status: 'idle' as const }, actions: { requestLink: vi.fn(async () => {}) } };
      const { d } = mounted(account);
      d.get('ob-login').fire('click');
      email(d, 'nope', false);
      submit(d);
      expect(account.actions.requestLink).not.toHaveBeenCalled();
    });
    it('keeps the form and names the problem when the link was not sent', async () => {
      const account = { view: { status: 'rate-limited' as const }, actions: { requestLink: vi.fn(async () => {}) } };
      const { d } = mounted(account);
      d.get('ob-new').fire('click'); // the double starts with every node visible; this runs the reset a real mount gets from its markup
      d.get('ob-login').fire('click');
      email(d, 'me@example.com');
      submit(d);
      await vi.waitFor(() => expect(d.get('ob-login-status').textContent).not.toBe(''));
      expect(d.get('ob-login-form').hidden).toBe(false);
      expect(d.get('ob-mail').hidden).toBe(true);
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
