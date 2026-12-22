import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountOnboarding, type OnboardingPorts } from '../../../src/ui/screens/onboarding';
import { EMAIL_SAMPLES } from '../../support/email-samples';
import { createAccountService } from '../../../src/app/account-service';
import { memoryAccount, replyOf } from '../app/memory-account';
import { fakeDom } from './fake-dom';
import { loadLang, setLang, t } from '../../../src/i18n';
import { NEWS, newestFirst, unreadCount } from '../../../src/data/news';
import type { AccountSaveView, AccountView } from '../../../src/ui/contracts/account';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n: () => {} }));
vi.mock('../../../src/ui/components/chips', () => ({ chips: vi.fn() }));
vi.mock('../../../src/render/skins/item-image', () => ({ drawResultWobble: vi.fn() }));
import { chips } from '../../../src/ui/components/chips';
import { drawResultWobble } from '../../../src/render/skins/item-image';
import { COLORS } from '../../../src/data/colors';
vi.mock('../../../src/ui/components/input-selection', () => ({ inputSelectionChips: () => {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: () => {}, screenToast: vi.fn() }));
import { screenToast } from '../../../src/ui/components/toast';
vi.mock('../../../src/ui/screens/profile', () => ({ renderCountrySelect: () => {} }));

/** Only the members `OnboardingPorts` declares. */
function ports(account?: NonNullable<OnboardingPorts['cloud']>['account']) {
  const createFromDraft = vi.fn(() => ({ name: 'Zed' })), show = vi.fn(), refreshButton = vi.fn(), render = vi.fn(), setLanguage = vi.fn(), title = vi.fn(), saveSettings = vi.fn();
  const ctx = {
    hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: false, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
    router: { show }, home: { title }, actions: { requestTilt: vi.fn(), setLanguage, saveSettings }, profileActions: { createFromDraft, refreshButton },
    query: { tiltDenied: false }, screens: { mainMenu: { render } }, session: { newsRead: [] as string[] }, cloud: account ? { account } : null,
  } as unknown as OnboardingPorts;
  return { ctx, createFromDraft, show, refreshButton, render, setLanguage, title, saveSettings };
}

/** The shared language select takes options through `add`, which the generic double lacks. */
function withLanguageSelect(d: ReturnType<typeof fakeDom>) {
  for (const id of ['ob-lang']) Object.assign(d.get(id), { add: vi.fn(), options: [] });
}

// A mount's wait ticks (real timers, up to a minute) look elements up through the global `document`. One that outlives its test
// would repaint the next test's nodes (send button, status line) with the old mount's state, so every timer a test starts ends with it.
const timers = new Set<ReturnType<typeof setTimeout>>();
beforeEach(() => {
  const start = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((...args: Parameters<typeof setTimeout>) => { const id = start(...args); timers.add(id); return id; }) as typeof setTimeout);
});
afterEach(() => { for (const id of timers) clearTimeout(id); timers.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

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
  it('shares one accessible globe language control outside the four view bodies (#2318)', () => {
    vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
    const d = fakeDom(), p = ports();
    withLanguageSelect(d);
    let markup = '';
    const insert = d.root.insertAdjacentHTML.bind(d.root);
    d.root.insertAdjacentHTML = (position, html) => { markup += html; insert(position, html); };
    mountOnboarding(d.root, p.ctx).render();
    expect(markup).toContain('class="ob-language"');
    expect(markup.indexOf('class="ob-language"')).toBeLessThan(markup.indexOf('id="ob-start"'));
    expect(markup).toContain('data-i18n-aria-label="screens.settings.language"');
    expect(markup).toContain('<ellipse cx="16" cy="16" rx="4.800" ry="11.500"/>');
    expect(markup.match(/id="ob-(?:start-)?lang"/g)).toHaveLength(1);
    expect(markup).not.toContain('for="ob-lang"');
  });

  it('creates the profile from the trimmed draft name and returns to the main menu', () => {
    vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
    const d = fakeDom(), p = ports();
    withLanguageSelect(d);
    const screen = mountOnboarding(d.root, p.ctx);
    screen.render();
    d.get('ob-name').fire('input', { target: { value: '  Zed  ' } });
    d.get('ob-go').fire('click');
    expect(p.createFromDraft).toHaveBeenCalledWith(expect.objectContaining({ name: 'Zed', color: 'Orange' }));
    expect(p.show).toHaveBeenCalledWith('m-step1');
    expect(p.title).toHaveBeenCalledOnce();
    expect(p.refreshButton).toHaveBeenCalledOnce();
    expect(p.render).toHaveBeenCalledOnce();
    expect(screen.previewColor).toBeNull();
    // The welcome belongs to the main menu: it closes on the next screen (#2160).
    expect(screenToast).toHaveBeenCalledWith(expect.any(String), d.get('m-step1'));
  });

  describe('the wobble beside the profile form (#2811)', () => {
    const fills = () => vi.mocked(drawResultWobble).mock.calls.map(call => call[1].fill);
    function opened() {
      vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
      vi.mocked(drawResultWobble).mockClear(); vi.mocked(chips).mockClear();
      const d = fakeDom(), p = ports();
      withLanguageSelect(d);
      mountOnboarding(d.root, p.ctx).render();
      return { d, hops: () => d.get('ob-wobble').classList.contains('hop') };
    }
    it('draws nothing on the start view and the draft colour once the form opens, without a hop', async () => {
      const { d, hops } = opened();
      expect(fills()).toEqual([]);
      d.get('ob-new').fire('click');
      await vi.waitFor(() => expect(fills()).toEqual([COLORS.Orange[0]]));
      expect(hops()).toBe(false);
    });
    it('takes a picked colour and hops', async () => {
      const { d, hops } = opened();
      d.get('ob-new').fire('click');
      const pick = vi.mocked(chips).mock.lastCall![3] as (color: string) => void;
      pick('Blau');
      await vi.waitFor(() => expect(fills().at(-1)).toBe(COLORS.Blau[0]));
      expect(hops()).toBe(true);
    });
    it('hops for a rolled name in the same colour, and not again when the form reopens', async () => {
      const { d, hops } = opened();
      d.get('ob-new').fire('click');
      await vi.waitFor(() => expect(fills()).toHaveLength(1));
      d.get('ob-rnd').fire('click');
      expect(hops()).toBe(true);
      expect(fills()).toHaveLength(1);
      // Back and in again: a class that stays would replay the hop without a choice.
      d.get('ob-back').fire('click'); d.get('ob-new').fire('click');
      expect(hops()).toBe(false);
    });
  });

  it('keeps the developer note and the legal notice off the onboarding; the legal links stay (#2163)', async () => {
    vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
    await loadLang('en'); setLang('en');
    try {
      const d = fakeDom(), p = ports();
      withLanguageSelect(d);
      let markup = '';
      const insert = d.root.insertAdjacentHTML.bind(d.root);
      d.root.insertAdjacentHTML = (position, html) => { markup += html; insert(position, html); };
      mountOnboarding(d.root, p.ctx).render();
      expect(markup).not.toContain('screens.onboard.note');
      expect(d.get('ob-legal').innerHTML).toContain(t('legal.imprint'));
      expect(d.get('ob-legal').innerHTML).not.toContain(t('legal.notice'));
    } finally { setLang('de'); }
  });

  describe('defaults of a new profile (#2161)', () => {
    function created(languages: readonly string[], newsRead: string[] = []) {
      vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
      vi.stubGlobal('navigator', { languages, language: languages[0] ?? '' });
      const d = fakeDom(), p = ports();
      Object.assign(p.ctx, { session: { newsRead } });
      withLanguageSelect(d);
      mountOnboarding(d.root, p.ctx).render();
      d.get('ob-go').fire('click');
      return p;
    }
    it('takes the country from the browser locale region when the list has it', () => {
      expect(created(['fr-FR', 'en']).createFromDraft).toHaveBeenCalledWith(expect.objectContaining({ country: 'FR' }));
      expect(created(['en-US']).createFromDraft).toHaveBeenCalledWith(expect.objectContaining({ country: 'US' }));
    });
    it('gives no country without a known region, never Germany by default', () => {
      expect(created(['en']).createFromDraft).toHaveBeenCalledWith(expect.objectContaining({ country: 'XX' }));
      expect(created(['lb-LU']).createFromDraft).toHaveBeenCalledWith(expect.objectContaining({ country: 'XX' }));
    });
    it('marks the news backlog read, so only the newest post can count as unread', () => {
      const newsRead = ['v0-11-0'], p = created(['en'], newsRead);
      const newest = newestFirst(NEWS)[0].id;
      expect(newsRead).not.toContain(newest);
      expect(new Set(newsRead)).toEqual(new Set(NEWS.filter(e => e.id !== newest).map(e => e.id)));
      expect(newsRead).toHaveLength(NEWS.length - 1);
      expect(unreadCount(NEWS, newsRead, Date.parse(`${NEWS.at(-1)!.date}T12:00:00Z`))).toBeLessThanOrEqual(1);
      expect(p.saveSettings).toHaveBeenCalledOnce();
    });
  });

  describe('start screen', () => {
    function mounted(account?: NonNullable<OnboardingPorts['cloud']>['account']) {
      vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
      const d = fakeDom(), p = ports(account);
      withLanguageSelect(d);
      const screen = mountOnboarding(d.root, p.ctx);
      const flags = () => ({ start: d.get('ob-start').hidden, profile: d.get('ob-profile').hidden, login: d.get('ob-loginview').hidden });
      return { d, p, screen, flags };
    }
    const email = (d: ReturnType<typeof fakeDom>, value: string, valid = true) => Object.assign(d.get('ob-email'), { value, checkValidity: () => valid });
    const submit = (d: ReturnType<typeof fakeDom>) => { const preventDefault = vi.fn(); d.get('ob-login-form').fire('submit', { preventDefault }); return preventDefault; };

    it('wears the shared close X as Back at the card corner of the profile and login views, out of the footer (#2309)', () => {
      vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
      const d = fakeDom(), p = ports();
      withLanguageSelect(d);
      const insert = vi.spyOn(d.root, 'insertAdjacentHTML');
      mountOnboarding(d.root, p.ctx);
      const html = insert.mock.calls.map(c => c[1]).join('');
      for (const [view, id] of [['ob-profile', 'ob-back'], ['ob-loginview', 'ob-login-back']]) {
        expect(html, `${id}: the first child of #${view}`).toMatch(new RegExp(`<div id="${view}" class="ob-body" hidden>\\s*<button id="${id}" class="pclose" type="button"><span class="x-label" data-i18n="screens.onboard.back"></span></button>`));
      }
      for (const footer of html.match(/<div class="actions">.*?<\/div>/g) ?? []) expect(footer).not.toMatch(/ob-back|ob-login-back/);
    });
    it('offers both choices and opens the profile form from "Play now"', () => {
      const { d, flags } = mounted();
      d.get('ob-new').fire('click');
      expect(flags()).toEqual({ start: true, profile: false, login: true });
    });
    it('names the dialog by the logo heading on the start view and by each inner view heading', () => {
      const { d, screen } = mounted();
      const card = Object.assign(d.get('m-onboard'), { setAttribute: vi.fn() });
      screen.render();
      expect(card.setAttribute).toHaveBeenLastCalledWith('aria-labelledby', 'ob-heading');
      d.get('ob-new').fire('click');
      expect(card.setAttribute).toHaveBeenLastCalledWith('aria-labelledby', 'ob-profile-heading');
      expect(d.get('m-title').textContent).toBe('');
      d.get('ob-back').fire('click');
      d.get('ob-login').fire('click');
      expect(card.setAttribute).toHaveBeenLastCalledWith('aria-labelledby', 'ob-login-heading');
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
      const account = { view: { status: 'idle' as 'idle' | 'sent' | 'error', session: null, busy: false }, actions: { requestLink: vi.fn(async () => { account.view.status = 'sent'; }), submitCode: vi.fn(async () => {}) } };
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
      const account = { view: { status: 'idle' as const, session: null, busy: false }, actions: { requestLink: vi.fn(async () => {}), submitCode: vi.fn(async () => {}) } };
      const { d } = mounted(account);
      d.get('ob-login').fire('click');
      email(d, 'nope', false);
      submit(d);
      expect(account.actions.requestLink).not.toHaveBeenCalled();
    });
    it.each(EMAIL_SAMPLES)('uses the server address rule for %s and names a refused address (#2780)', (raw, expected) => {
      const account = { view: { status: 'idle' as const, session: null, busy: false }, actions: { requestLink: vi.fn(async () => {}), submitCode: vi.fn(async () => {}) } };
      const { d } = mounted(account);
      d.get('ob-login').fire('click');
      email(d, raw, expected === null);   // the browser's own check says the opposite, so it cannot decide
      submit(d);
      if (expected === null) {
        expect(account.actions.requestLink).not.toHaveBeenCalled();
        expect(d.get('ob-login-status').textContent).toBe(`${t('account.status.email')} ${t('account.status.email.hint')}`);
        expect(d.get('ob-email').value).toBe(raw);
      } else expect(account.actions.requestLink).toHaveBeenCalledWith(raw);
    });
    it('leaves the address check to the shared rule, not to the browser (#2780)', () => {
      const d = fakeDom(), insert = vi.spyOn(d.root, 'insertAdjacentHTML');
      withLanguageSelect(d);
      vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
      mountOnboarding(d.root, ports().ctx);
      expect(insert.mock.calls.map(c => c[1]).join('')).toMatch(/<form id="ob-login-form" novalidate>/);
    });
    it('names the address when the server refuses it (#2780)', async () => {
      const mem = memoryAccount(() => replyOf(400, { error: 'email' }));
      const service = createAccountService({ requests: mem.for, changed() {} });
      const { d } = mounted({ view: service.view, actions: service });
      d.get('ob-login').fire('click'); email(d, 'me@example.com'); submit(d);
      await vi.waitFor(() => expect(d.get('ob-login-send').textContent).toBe(t('account.send')));
      expect(d.get('ob-login-status').textContent).toBe(`${t('account.status.email')} ${t('account.status.email.hint')}`);
    });
    it('shows no error for a mail or a code that a running session read keeps from being sent (#2780)', async () => {
      let answerRead = (): void => {};
      const mem = memoryAccount(req => req.method === 'GET' ? new Promise(done => { answerRead = () => done(replyOf(401, {})); }) : replyOf(202, { status: 'sent' }));
      const service = createAccountService({ requests: mem.for, changed() {} });
      const { d } = mounted({ view: service.view, actions: service });
      const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
      d.get('ob-new').fire('click'); d.get('ob-login').fire('click');
      let read = service.refresh();
      email(d, 'me@example.com'); submit(d); await flush();
      expect(mem.requests).toHaveLength(1);
      expect(d.get('ob-login-status').textContent).toBe('');
      answerRead(); await read;
      submit(d);
      await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
      read = service.refresh();
      d.get('ob-code').value = '123456'; d.get('ob-code-form').fire('submit', { preventDefault() {} }); await flush();
      expect(mem.requests.map(r => r.method)).toEqual(['GET', 'POST', 'GET']);
      expect(d.get('ob-login-status').textContent).toBe('');
      expect(d.get('ob-code').value).toBe('123456');
      answerRead(); await read;
    });
    it('keeps the form and names the problem when the link was not sent', async () => {
      const account = { view: { status: 'rate-limited' as const, session: null, busy: false }, actions: { requestLink: vi.fn(async () => {}), submitCode: vi.fn(async () => {}) } };
      const { d } = mounted(account);
      d.get('ob-new').fire('click'); // the double starts with every node visible; this runs the reset a real mount gets from its markup
      d.get('ob-login').fire('click');
      email(d, 'me@example.com');
      submit(d);
      await vi.waitFor(() => expect(d.get('ob-login-status').textContent).not.toBe(''));
      expect(d.get('ob-login-form').hidden).toBe(false);
      expect(d.get('ob-mail').hidden).toBe(true);
    });
    it.each(['error', 'unavailable'] as const)('shows a request-link %s hint on the form and after a resend (#2236)', async status => {
      vi.useFakeTimers();
      try {
        const view = { status: 'idle' as AccountView['status'], session: null, busy: false };
        const requestLink = vi.fn(async () => { view.status = status; });
        const { d, screen } = mounted({ view, actions: { requestLink, submitCode: vi.fn(async () => {}) } });
        d.get('ob-login').fire('click'); email(d, 'me@example.com'); submit(d);
        await vi.advanceTimersByTimeAsync(0);
        const expected = `${t(`account.status.${status}`)} ${t(`account.status.${status}.hint`)}`;
        expect(d.get('ob-login-status').textContent).toBe(expected);
        expect(d.get('ob-login-form').hidden).toBe(false);
        screen.render();
        expect(d.get('ob-login-status').textContent).toBe(expected);
        requestLink.mockImplementation(async () => { view.status = 'sent'; });
        submit(d); await vi.advanceTimersByTimeAsync(60_000);
        requestLink.mockImplementation(async () => { view.status = status; });
        d.get('ob-resend').fire('click'); await vi.advanceTimersByTimeAsync(0);
        expect(d.get('ob-login-status').textContent).toBe(expected);
        expect(d.get('ob-mail').hidden).toBe(false);
      } finally { vi.useRealTimers(); }
    });
    describe('mail view: sending state, resend and a changed address (#2312)', () => {
      /** A link request that stays open until the test settles it, so the running state can be read. */
      function pendingLogin() {
        const view: { status: AccountView['status']; session: null; busy: boolean; retryAfterMs?: number } = { status: 'idle', session: null, busy: false };
        let settle = (): void => {};
        const requestLink = vi.fn((_email: string) => new Promise<boolean | void>(resolve => { settle = resolve; }));
        const m = mounted({ view, actions: { requestLink, submitCode: vi.fn(async () => {}) } });
        m.d.get('ob-new').fire('click'); // runs the reset a real mount gets from its markup
        m.d.get('ob-login').fire('click');
        email(m.d, 'me@example.com');
        return { ...m, requestLink, settle: async (status: AccountView['status'] = 'sent', retryAfterMs?: number) => {
          view.status = status; view.retryAfterMs = retryAfterMs; settle(); await vi.advanceTimersByTimeAsync(0);
        } };
      }
      it('keeps the cooldown of an address through Back and "Change email"; the same address shows its mail view again unsent', async () => {
        vi.useFakeTimers();
        const { d, settle, requestLink } = pendingLogin();
        submit(d); await settle();
        await vi.advanceTimersByTimeAsync(5000);
        d.get('ob-mail-change').fire('click');
        email(d, 'me@example.com'); submit(d);
        expect(requestLink).toHaveBeenCalledOnce();
        expect(d.get('ob-mail').hidden).toBe(false);
        expect(d.get('ob-resend').disabled).toBe(true);
        expect(d.get('ob-resend').textContent).toBe(t('screens.onboard.resendIn', { seconds: 55 }));
        d.get('ob-login-back').fire('click'); d.get('ob-login').fire('click');
        email(d, ' ME@example.com '); submit(d);
        expect(requestLink).toHaveBeenCalledOnce();
        expect(d.get('ob-resend').textContent).toBe(t('screens.onboard.resendIn', { seconds: 55 }));
      });
      it('sends to a different address at once', async () => {
        vi.useFakeTimers();
        const { d, settle, requestLink } = pendingLogin();
        submit(d); await settle();
        d.get('ob-mail-change').fire('click');
        email(d, 'other@example.com'); submit(d);
        expect(requestLink).toHaveBeenLastCalledWith('other@example.com');
        await settle();
        expect(d.get('ob-mail-text').textContent).toContain('other@example.com');
      });
      it('after a rate-limited resend keeps the resend disabled for the wait the server named and says how long', async () => {
        vi.useFakeTimers();
        const { d, settle } = pendingLogin();
        submit(d); await settle();
        await vi.advanceTimersByTimeAsync(60_000);
        d.get('ob-resend').fire('click'); await settle('rate-limited', 30_000);
        const resend = d.get('ob-resend');
        expect(resend.disabled).toBe(true);
        expect(resend.textContent).toBe(t('screens.onboard.resendIn', { seconds: 30 }));
        expect(d.get('ob-login-status').textContent).toBe(t('screens.onboard.waitSeconds', { seconds: 30 }));
        await vi.advanceTimersByTimeAsync(1000);
        expect(d.get('ob-login-status').textContent).toBe(t('screens.onboard.waitSeconds', { seconds: 29 }));
        await vi.advanceTimersByTimeAsync(29_000);
        expect(resend.disabled).toBe(false);
        expect(d.get('ob-login-status').textContent).toBe('');
      });
      it('after a rate-limited first send without a stated wait keeps Send disabled for the normal cooldown and says how long', async () => {
        vi.useFakeTimers();
        const { d, settle, requestLink } = pendingLogin();
        submit(d); await settle('rate-limited');
        expect(d.get('ob-login-form').hidden).toBe(false);
        expect(d.get('ob-login-send').disabled).toBe(true);
        expect(d.get('ob-login-status').textContent).toBe(t('screens.onboard.waitSeconds', { seconds: 60 }));
        submit(d);
        expect(requestLink).toHaveBeenCalledOnce();
        email(d, 'other@example.com'); d.get('ob-email').fire('input');
        expect(d.get('ob-login-send').disabled).toBe(false);
        email(d, 'me@example.com'); d.get('ob-email').fire('input');
        await vi.advanceTimersByTimeAsync(60_000);
        expect(d.get('ob-login-send').disabled).toBe(false);
        expect(d.get('ob-login-status').textContent).toBe('');
      });
      const type = (d: ReturnType<typeof fakeDom>, value: string) => { email(d, value); d.get('ob-email').fire('input'); };
      it('drops the address error when the address is edited (#2780)', () => {
        const { d } = pendingLogin();
        type(d, 'nope'); submit(d);
        expect(d.get('ob-login-status').textContent).toContain(t('account.status.email'));
        type(d, 'nope@');
        expect(d.get('ob-login-status').textContent).toBe('');
      });
      it('counts a refused address down again after an invalid entry was corrected (#2780)', async () => {
        vi.useFakeTimers();
        const { d, settle } = pendingLogin();
        submit(d); await settle('rate-limited', 30_000);
        type(d, 'nope'); submit(d);
        type(d, 'other@example.com');
        expect(d.get('ob-login-status').textContent).toBe('');
        type(d, 'me@example.com');
        expect(d.get('ob-login-send').disabled).toBe(true);
        expect(d.get('ob-login-status').textContent).toBe(t('screens.onboard.waitSeconds', { seconds: 30 }));
        await vi.advanceTimersByTimeAsync(1000);
        expect(d.get('ob-login-status').textContent).toBe(t('screens.onboard.waitSeconds', { seconds: 29 }));
      });
      it('starts no cooldown for a resend the service dropped (#2780)', async () => {
        vi.useFakeTimers();
        const { d, settle, requestLink } = pendingLogin();
        submit(d); await settle();
        await vi.advanceTimersByTimeAsync(60_000);
        requestLink.mockImplementation(async () => false);   // the open mail keeps `sent`
        d.get('ob-resend').fire('click'); await vi.advanceTimersByTimeAsync(0);
        expect(d.get('ob-resend').disabled).toBe(false);
        expect(d.get('ob-resend').textContent).toBe(t('account.resend'));
      });
      afterEach(() => { vi.useRealTimers(); });

      it('reads "Sending…" on the send button while the request runs, then its label again', async () => {
        vi.useFakeTimers();
        const { d, settle } = pendingLogin();
        submit(d);
        expect(d.get('ob-login-send').textContent).toBe(t('account.sending'));
        expect(d.get('ob-login-send').disabled).toBe(true);
        await settle();
        expect(d.get('ob-login-send').textContent).toBe(t('account.send'));
        expect(d.get('ob-login-send').disabled).toBe(false);
      });
      it('offers a resend that counts the cooldown down in seconds and is disabled until it ends', async () => {
        vi.useFakeTimers();
        const { d, settle, requestLink } = pendingLogin();
        submit(d); await settle();
        const resend = d.get('ob-resend');
        expect(d.get('ob-mail').hidden).toBe(false);
        expect(resend.disabled).toBe(true);
        expect(resend.textContent).toBe(t('screens.onboard.resendIn', { seconds: 60 }));
        await vi.advanceTimersByTimeAsync(1000);
        expect(resend.textContent).toBe(t('screens.onboard.resendIn', { seconds: 59 }));
        await vi.advanceTimersByTimeAsync(59_000);
        expect(resend.disabled).toBe(false);
        expect(resend.textContent).toBe(t('account.resend'));
        resend.fire('click');
        expect(requestLink).toHaveBeenLastCalledWith('me@example.com');
        expect(resend.textContent).toBe(t('account.sending'));
        await settle();
        expect(resend.disabled).toBe(true);
        expect(resend.textContent).toBe(t('screens.onboard.resendIn', { seconds: 60 }));
      });
      it('starts the cooldown of the address when the mail answer arrives after Back (#2710)', async () => {
        vi.useFakeTimers();
        const { d, flags, settle, requestLink } = pendingLogin();
        submit(d);
        d.get('ob-login-back').fire('click');
        await settle();
        expect(flags()).toEqual({ start: false, profile: true, login: true });
        expect(d.get('ob-mail').hidden).toBe(true);
        await vi.advanceTimersByTimeAsync(5000);
        d.get('ob-login').fire('click'); submit(d);
        expect(requestLink).toHaveBeenCalledOnce();
        expect(d.get('ob-mail').hidden).toBe(false);
        expect(d.get('ob-resend').textContent).toBe(t('screens.onboard.resendIn', { seconds: 55 }));
      });
      it('names the address the mail went to and lets the player change it', async () => {
        vi.useFakeTimers();
        const { d, settle } = pendingLogin();
        submit(d); await settle();
        expect(d.get('ob-mail-text').textContent).toContain('me@example.com');
        d.get('ob-mail-change').fire('click');
        expect(d.get('ob-login-form').hidden).toBe(false);
        expect(d.get('ob-mail').hidden).toBe(true);
        expect(d.get('ob-email').value).toBe('me@example.com');
      });
    });
    describe('sign-in code', () => {
      type Status = AccountView['status'];
      function sentLogin(opts: { code?: Status; session?: boolean; saves?: { status: AccountSaveView['status']; after?: AccountSaveView['status'] } } = {}) {
        const view = { status: 'idle' as Status, session: null as AccountView['session'] };
        const saves = opts.saves && { view: { status: opts.saves.status } as { status: AccountSaveView['status'] },
          actions: { newDevice: vi.fn(async () => { saves!.view.status = opts.saves!.after ?? 'ready'; }) } };
        const account = { view, saves, open: vi.fn(),
          actions: { requestLink: vi.fn(async () => { view.status = 'sent'; }),
            submitCode: vi.fn(async () => { view.status = opts.code ?? 'idle'; if (opts.session) view.session = { accountId: 'a', isAdmin: false, csrfToken: 'c' }; }) } };
        const m = mounted(account as unknown as NonNullable<OnboardingPorts['cloud']>['account']);
        // The reset a real mount gets from its markup: the mail view starts hidden, so the waits on it wait for the mail (the double starts every node shown).
        m.d.get('ob-new').fire('click');
        m.d.get('ob-login').fire('click'); email(m.d, 'me@example.com'); submit(m.d);
        return { ...m, account, view, saves };
      }
      const enter = (d: ReturnType<typeof fakeDom>, value: string) => { d.get('ob-code').value = value; d.get('ob-code-form').fire('submit', { preventDefault() {} }); };
      it('translates mail and error copy in place without clearing typed fields (#2318)', async () => {
        await loadLang('en'); setLang('de');
        const { d, screen } = sentLogin({ code: 'wrong-code' });
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        enter(d, '123456');
        await vi.waitFor(() => expect(d.get('ob-login-status').textContent).toContain(t('account.status.wrong-code')));
        try {
          setLang('en'); screen.render();
          expect(d.get('ob-mail-text').textContent).toBe(t('screens.onboard.mailText', { email: 'me@example.com' }));
          expect(d.get('ob-login-status').textContent).toContain(t('account.status.wrong-code'));
          expect(d.get('ob-code').value).toBe('123456');
          expect(d.get('ob-email').value).toBe('me@example.com');
        } finally { setLang('de'); }
      });
      it('does not restore an old login error after a resend wait ends (#2318)', async () => {
        vi.useFakeTimers();
        try {
          const { d, view, account, screen } = sentLogin({ code: 'wrong-code' });
          await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
          enter(d, '123456');
          await vi.waitFor(() => expect(d.get('ob-login-status').textContent).toContain(t('account.status.wrong-code')));
          await vi.advanceTimersByTimeAsync(60000);
          account.actions.requestLink = vi.fn(async () => { view.status = 'rate-limited'; });
          d.get('ob-resend').fire('click');
          await vi.waitFor(() => expect(d.get('ob-login-status').textContent).toContain(t('screens.onboard.waitSeconds', { seconds: 60 })));
          await vi.advanceTimersByTimeAsync(60000);
          expect(d.get('ob-login-status').textContent).toBe('');
          screen.render();
          expect(d.get('ob-login-status').textContent).toBe('');
        } finally { vi.useRealTimers(); }
      });
      it('shows the code field next to the mail text', async () => {
        const { d } = sentLogin();
        const labelledBy = vi.spyOn(d.get('m-onboard'), 'setAttribute');
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        expect(d.get('ob-code-form').hidden).toBe(false);
        expect(d.get('ob-mail-text').textContent).toContain('me@example.com');
        expect(labelledBy).toHaveBeenLastCalledWith('aria-labelledby', 'ob-mail-heading');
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
        const labelledBy = vi.spyOn(d.get('m-onboard'), 'setAttribute');
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        enter(d, '000000');
        await vi.waitFor(() => expect(d.get('ob-login-form').hidden).toBe(false));
        expect(d.get('ob-mail').hidden).toBe(true);
        expect(d.get('ob-login-status').textContent).toContain(t(`account.status.${status}.hint`));
        expect(labelledBy).toHaveBeenLastCalledWith('aria-labelledby', 'ob-login-heading');
      });
      it.each(['code-locked', 'code-expired'] as const)('ends the wait of the address after %s, so a new mail goes out at once (#2312)', async status => {
        const { d, account } = sentLogin({ code: status });
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        enter(d, '000000');
        await vi.waitFor(() => expect(d.get('ob-login-form').hidden).toBe(false));
        expect(d.get('ob-login-send').disabled).toBe(false);
        submit(d);
        expect(account.actions.requestLink).toHaveBeenCalledTimes(2);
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
        const { d, saves, account: a, flags } = sentLogin({ session: true, saves: { status: 'device-bound' } });
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        enter(d, '123456');
        await vi.waitFor(() => expect(saves!.actions.newDevice).toHaveBeenCalledOnce());
        expect(a.open).not.toHaveBeenCalled();
        expect(flags().profile).toBe(true);
      });
      it('opens the account tab when the sync is in conflict', async () => {
        const { d, saves, account: a } = sentLogin({ session: true, saves: { status: 'conflict' } });
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        enter(d, '123456');
        await vi.waitFor(() => expect(a.open).toHaveBeenCalledOnce());
        expect(saves!.actions.newDevice).not.toHaveBeenCalled();
      });
      it('falls back to the account tab when registering the device fails', async () => {
        const { d, account: a } = sentLogin({ session: true, saves: { status: 'device-bound', after: 'error' } });
        await vi.waitFor(() => expect(d.get('ob-mail').hidden).toBe(false));
        enter(d, '123456');
        await vi.waitFor(() => expect(a.open).toHaveBeenCalledOnce());
      });
      describe('answer after Back (#2710)', () => {
        /** A code check that stays open while the player presses Back; `answer` lets the reply arrive. */
        async function backDuringCheck(opts: Parameters<typeof sentLogin>[0]) {
          const m = sentLogin(opts), reply = m.account.actions.submitCode;
          m.screen.render();
          await vi.waitFor(() => expect(m.d.get('ob-mail').hidden).toBe(false));
          let release = (): void => {};
          const held = new Promise<void>(resolve => { release = resolve; });
          m.account.actions.submitCode = vi.fn(async () => { await held; await reply(); });
          enter(m.d, '123456');
          m.d.get('ob-login-back').fire('click');
          return { ...m, answer: async () => { release(); await new Promise(resolve => setTimeout(resolve)); } };
        }
        it('loads the account profile after a good code', async () => {
          const { d, saves, account, answer } = await backDuringCheck({ session: true, saves: { status: 'device-bound' } });
          await answer();
          expect(saves!.actions.newDevice).toHaveBeenCalledOnce();
          expect(account.open).not.toHaveBeenCalled();
          expect(d.get('ob-login-status').textContent).toBe('');
        });
        it('opens the account tab when the sync does not become ready', async () => {
          const { account, answer } = await backDuringCheck({ session: true, saves: { status: 'conflict' } });
          await answer();
          expect(account.open).toHaveBeenCalledOnce();
        });
        it('registers the device but does not leave the game for the account tab once a profile was created', async () => {
          const { d, saves, account, answer } = await backDuringCheck({ session: true, saves: { status: 'device-bound', after: 'conflict' } });
          d.get('ob-new').fire('click'); d.get('ob-go').fire('click');
          await answer();
          expect(saves!.actions.newDevice).toHaveBeenCalledOnce();
          expect(account.open).not.toHaveBeenCalled();
        });
        it.each(['wrong-code', 'code-locked', 'code-expired'] as const)('shows no text and moves no focus after %s', async code => {
          const { d, flags, answer } = await backDuringCheck({ code });
          const focus = vi.spyOn(d.get('ob-code'), 'focus');
          await answer();
          expect(flags()).toEqual({ start: false, profile: true, login: true });
          expect(focus).not.toHaveBeenCalled();
          d.get('ob-login').fire('click');
          expect(d.get('ob-login-status').textContent).toBe('');
        });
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
