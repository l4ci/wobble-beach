import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUrlNavigation } from '../../../src/app/navigation/url-navigation';
import { initDestinations, stepDestination, type NavFacts } from '../../../src/app/navigation/destinations';
import { createSetLanguage } from '../../../src/app/language';
import { getLang, setLang } from '../../../src/i18n';

afterEach(() => setLang('de'));

/** Traversals are queued; each event sees the destination's actual URL and state. */
function browser(href = 'https://wobble.test/de/#/home') {
  const stack = [{ href, state: { preserved: 'yes' } as unknown }];
  let position = 0;
  const events: number[] = [];
  const location = { get href() { return stack[position]!.href; } };
  const history = {
    get state() { return stack[position]!.state; },
    pushState: vi.fn((state: unknown, _title: string, url?: string | URL | null) => {
      stack.splice(position + 1); stack.push({ href: new URL(String(url), location.href).href, state }); position++;
    }),
    replaceState: vi.fn((state: unknown, _title: string, url?: string | URL | null) => {
      stack[position] = { href: new URL(String(url), location.href).href, state };
    }),
    go: vi.fn((delta: number) => { const next = position + delta; if (next >= 0 && next < stack.length) events.push(next); }),
  };
  return {
    location, history, stack,
    step(nav: { intake(): void }) { if (events.length) { position = events.shift()!; nav.intake(); nav.intake(); } },
    flush(nav: { intake(): void }) { let guard = 0; while (events.length) { if (++guard > 30) throw new Error('history loop'); position = events.shift()!; nav.intake(); nav.intake(); } },
    hash(hash: string) { stack.splice(position + 1); stack.push({ href: new URL(hash, location.href).href, state: null }); position++; },
    external() { stack.push({ href: 'https://other.test/', state: null }); position = stack.length - 1; },
    get position() { return position; },
  };
}
function fixture(retainLiveGuard = false, pauseHash?: string, href?: string) {
  const b = browser(href);
  let route = '#/home', live = false;
  const decisions: ((leave: boolean) => void)[] = [];
  const apply = vi.fn((url: URL) => { route = url.hash; });
  const pause = vi.fn(() => { if (pauseHash) route = pauseHash; });
  const leave = vi.fn(() => { if (!retainLiveGuard) live = false; route = '#/home'; });
  const language = vi.fn(setLang);
  const beforeIntake = vi.fn(() => true);
  const traverse = vi.fn();
  const nav = createUrlNavigation({ ...b, apply, route: () => route, language, beforeIntake, traverse,
    requiresLeave: (url: URL) => live && url.hash !== '#/match' && url.hash !== '#/settings',
    pause, leave, confirmLeave: (resolve: (leave: boolean) => void) => decisions.push(resolve), identity: () => live ? 42 : null,
  });
  nav.start();
  return { ...b, nav, apply, pause, leave, language, beforeIntake, decisions, traverse,
    visit(hash: string) { route = hash; nav.changed(); },
    match() { live = true; route = '#/match'; nav.changed(); },
  };
}

describe('route parsing and history transactions', () => {
  it.each(['de', 'en'] as const)('applies a fresh %s entry language while retaining query and route', lang => {
    setLang(lang === 'de' ? 'en' : 'de');
    const href = `https://wobble.test/${lang}/?room=K7QD#/settings`;
    const f = fixture(false, undefined, href);
    expect(getLang()).toBe(lang);
    expect(f.location.href).toBe(href);
    expect(f.language).toHaveBeenCalledExactlyOnceWith(lang);
    f.nav.start();
    expect(f.language).toHaveBeenCalledOnce();
  });
  it('reapplies a deferred destination once prerequisites change even at the same URL', () => {
    const f = fixture();
    f.nav.resume();
    expect(f.apply).toHaveBeenCalledTimes(2);
    expect(f.apply).toHaveBeenLastCalledWith(expect.any(URL), 'initial');
    expect(f.history.pushState).not.toHaveBeenCalled();
  });
  it('restores the current entry before Stay, stays paused and ignores duplicate events', () => {
    const f = fixture(); f.visit('#/setup'); f.match(); f.history.go(-1); f.flush(f.nav);
    expect(f.pause).toHaveBeenCalledTimes(1);
    expect(f.decisions).toHaveLength(1);
    expect(f.location.href).toContain('#/match');
    f.decisions[0]!(false);
    expect(f.leave).not.toHaveBeenCalled();
    expect(f.history.pushState).toHaveBeenCalledTimes(2);
    expect(f.apply).toHaveBeenCalledTimes(1);
  });
  it('publishes the paused route after Stay both before and after owned restoration', () => {
    for (const stayBeforeRestoration of [false, true]) {
      const f = fixture(false, '#/match/pause'); f.visit('#/setup'); f.match();
      f.history.go(-1); f.step(f.nav);
      if (!stayBeforeRestoration) f.flush(f.nav);
      f.decisions[0]!(false); f.flush(f.nav);
      expect(f.location.href).toContain('#/match/pause');
      expect(f.history.pushState).toHaveBeenCalledTimes(2);
      expect(f.leave).not.toHaveBeenCalled();
    }
  });
  it('Leave traverses to the exact requested entry once without pushing history', () => {
    const f = fixture(); f.visit('#/setup'); f.match(); f.history.go(-1); f.flush(f.nav);
    f.decisions[0]!(true); f.flush(f.nav);
    expect(f.location.href).toContain('#/setup');
    expect(f.leave).toHaveBeenCalledTimes(1);
    expect(f.apply).toHaveBeenCalledTimes(2);
    expect(f.history.pushState).toHaveBeenCalledTimes(2);
  });
  it('preserves the future match entry against a late leave callback until authorized traversal finishes', async () => {
    const f = fixture(); f.visit('#/setup'); f.match(); f.history.go(-1); f.flush(f.nav);
    f.decisions[0]!(true);
    f.nav.changed(true); f.nav.schedule();
    await Promise.resolve();
    expect(f.stack[2]!.href).toContain('#/match');
    f.flush(f.nav);
    expect(f.location.href).toContain('#/setup');
    f.history.go(1); f.flush(f.nav);
    expect(f.location.href).toContain('#/match');
    expect(f.history.pushState).toHaveBeenCalledTimes(2);
  });
  it('defers accepted traversal until restoration and rejects a repeated decision', () => {
    const f = fixture(false, '#/match/pause'); f.visit('#/setup'); f.match(); f.history.go(-1); f.step(f.nav);
    f.decisions[0]!(true); f.decisions[0]!(true);
    expect(f.leave).toHaveBeenCalledTimes(1);
    f.flush(f.nav);
    expect(f.location.href).toContain('#/setup');
    expect(f.apply).toHaveBeenCalledTimes(2);
  });
  it('authorizes only the exact accepted traversal even when the live guard remains true', () => {
    const f = fixture(true); f.visit('#/setup'); f.match(); f.history.go(-1); f.flush(f.nav);
    f.decisions[0]!(true); f.flush(f.nav);
    expect(f.location.href).toContain('#/setup');
    expect(f.decisions).toHaveLength(1);
    f.hash('#/other'); f.nav.intake();
    expect(f.decisions).toHaveLength(2);
  });
  it('lets a direct hash replace a pending owned traversal without looping', () => {
    const f = fixture(); f.visit('#/setup'); f.match(); f.history.go(-1); f.step(f.nav);
    f.hash('#/other'); f.nav.intake(); f.decisions[0]!(true); f.flush(f.nav);
    expect(f.location.href).toContain('#/other');
    expect(f.leave).toHaveBeenCalledTimes(1);
    expect(f.decisions).toHaveLength(1);
    expect(f.history.pushState).toHaveBeenCalledTimes(2);
  });
  it('suppresses a restoration that arrives after Stay and allows a new transaction', () => {
    const f = fixture(); f.match(); f.history.go(-1); f.step(f.nav);
    f.decisions[0]!(false); f.flush(f.nav);
    expect(f.apply).toHaveBeenCalledTimes(1);
    f.history.go(-1); f.flush(f.nav);
    expect(f.decisions).toHaveLength(2);
    expect(f.pause).toHaveBeenCalledTimes(2);
  });
  it('keeps only the latest destination after rapid Back twice then Forward', () => {
    const f = fixture(); f.visit('#/setup'); f.visit('#/other'); f.match();
    f.history.go(-1); f.history.go(-2); f.step(f.nav); f.step(f.nav);
    f.history.go(1); f.flush(f.nav);
    expect(f.decisions).toHaveLength(1);
    f.decisions[0]!(true); f.flush(f.nav);
    expect(f.location.href).toContain('#/other');
    expect(f.leave).toHaveBeenCalledTimes(1);
    expect(f.history.pushState).toHaveBeenCalledTimes(3);
  });
  it('replaces a direct hash edit back while pending and replaces the latest hash after Leave', () => {
    const f = fixture(); f.match(); f.hash('#/setup'); f.nav.intake();
    expect(f.location.href).toContain('#/match');
    f.hash('#/other'); f.nav.intake();
    expect(f.decisions).toHaveLength(1);
    f.decisions[0]!(true); f.nav.intake();
    expect(f.location.href).toContain('#/other');
    expect(f.leave).toHaveBeenCalledTimes(1);
    expect(f.history.pushState).toHaveBeenCalledTimes(1);
  });
  it('ignores stale decision callbacks and allows safe settings without a decision', () => {
    const f = fixture(); f.match(); f.hash('#/setup'); f.nav.intake();
    f.decisions[0]!(false); f.hash('#/other'); f.nav.intake();
    f.decisions[0]!(true);
    expect(f.leave).not.toHaveBeenCalled();
    f.decisions[1]!(false); f.hash('#/settings'); f.nav.intake();
    expect(f.location.href).toContain('#/settings');
    expect(f.decisions).toHaveLength(2);
  });
  it('deduplicates popstate plus hashchange without a second history write', () => {
    const f = fixture(); f.visit('#/setup'); const writes = f.history.replaceState.mock.calls.length;
    f.history.go(-1); f.flush(f.nav);
    expect(f.apply).toHaveBeenCalledTimes(2);
    expect(f.history.replaceState).toHaveBeenCalledTimes(writes + 1);
    f.history.go(-1); f.flush(f.nav);
    expect(f.apply).toHaveBeenCalledTimes(2);
  });
  it('returns to a requested parent across sibling tabs without adding entries', () => {
    const f = fixture(); f.visit('#/profile'); f.visit('#/profile/stats'); f.visit('#/profile/achievements');
    const fallback = vi.fn(), count = f.stack.length;
    f.nav.back(fallback, '/profile'); f.flush(f.nav);
    expect(f.location.href).toContain('#/profile');
    expect(new URL(f.location.href).hash).toBe('#/profile');
    expect(f.history.state).toMatchObject({ wbNav: { index: 1 } });
    expect(fallback).not.toHaveBeenCalled();
    expect(f.stack).toHaveLength(count);
    expect(f.traverse).toHaveBeenCalledOnce();   // the Back tap waits for the step's close sound (#2299)
    f.nav.back(fallback); f.flush(f.nav);
    expect(f.history.state).toMatchObject({ wbNav: { index: 0 } });
  });
  it('returns to the home entry across sibling tabs when the parent is the empty home route', () => {
    // The fixture starts on '#/home'; the real home route is the empty hash, so visit it as its own entry.
    const f = fixture(); f.visit(''); f.visit('#/profile/achievements'); f.visit('#/profile/stats'); f.visit('#/profile/achievements');
    const fallback = vi.fn(), count = f.stack.length;
    f.nav.back(fallback, ''); f.flush(f.nav);
    expect(new URL(f.location.href).hash).toBe('');
    expect(f.history.state).toMatchObject({ wbNav: { index: 1 } });
    expect(fallback).not.toHaveBeenCalled();
    expect(f.stack).toHaveLength(count);
  });
  it('uses the screen parent fallback when a requested route has no owned entry', () => {
    const f = fixture(); f.visit('#/profile/stats'); f.visit('#/profile/achievements');
    const fallback = vi.fn(() => f.apply(new URL('https://wobble.test/de/#/profile')));
    f.nav.back(fallback, '/profile');
    expect(fallback).toHaveBeenCalledOnce();
    expect(new URL(f.location.href).hash).toBe('#/profile');
    expect(f.stack).toHaveLength(3);
  });
  it('uses direct Back fallback once and preserves unrelated state and session identity', () => {
    const f = fixture(); const fallback = vi.fn(); f.nav.back(fallback);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(f.traverse).not.toHaveBeenCalled();   // no history step: nothing to wait for
    expect(f.history.state).toMatchObject({ preserved: 'yes', wbNav: { v: 1, index: 0 } });
    f.match(); expect(f.history.state).toMatchObject({ wbNav: { identity: 42 } });
  });
  it('does not trap an external destination or create a replacement entry', () => {
    const f = fixture(); f.match(); const writes = f.history.replaceState.mock.calls.length;
    f.external(); f.nav.intake();
    expect(f.pause).not.toHaveBeenCalled();
    expect(f.history.replaceState).toHaveBeenCalledTimes(writes);
    expect(f.location.href).toBe('https://other.test/');
  });
  it('scrubs an intercepted account link under write suppression and stamps the account route', () => {
    const b = browser(); let route = '#/home';
    const apply = vi.fn();
    let nav!: ReturnType<typeof createUrlNavigation>;
    nav = createUrlNavigation({ ...b, route: () => route, language: setLang, apply,
      beforeIntake: url => {
        if (!url.hash.includes('token')) return true;
        b.history.replaceState(b.history.state, '', '/de/?room=K7QD');
        route = '#/account'; nav.changed(); nav.schedule();
        return false;
      },
    });
    nav.start(); b.hash('#token=secret'); nav.intake();
    expect(b.location.href).toBe('https://wobble.test/de/?room=K7QD#/account');
    expect(b.history.state).toMatchObject({ wbNav: { v: 1, index: 1 } });
    expect(b.history.pushState).not.toHaveBeenCalled();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(b.history.state)).not.toContain('secret');
  });
  it('keeps the selected language for same-hash traversal and rewrites the old path', () => {
    const f = fixture(); setLang('en'); f.nav.changed(); f.history.go(-1); f.flush(f.nav);
    expect(getLang()).toBe('en');
    expect(f.location.href).toBe('https://wobble.test/en/#/home');
    expect(f.language).toHaveBeenCalledExactlyOnceWith('de');
    expect(f.history.pushState).toHaveBeenCalledOnce();
  });
  it('permits intake interception before live-match guards', () => {
    const f = fixture();
    f.beforeIntake.mockReturnValue(false); f.match(); f.hash('#/setup'); f.nav.intake();
    expect(f.pause).not.toHaveBeenCalled();
  });
  it.each(['de', 'en'] as const)('retains a selection from %s through Back, Forward and screen Back', initial => {
    const selected = initial === 'de' ? 'en' : 'de';
    const f = fixture(false, undefined, `https://wobble.test/${initial}/?room=K7QD#/home`);
    f.visit('#/profile'); f.visit('#/settings');
    setLang(selected); f.nav.replaceLanguage();
    const count = f.stack.length;
    for (const [delta, route, index] of [[-1, 'profile', 1], [-1, 'home', 0], [1, 'profile', 1], [1, 'settings', 2]] as const) {
      f.history.go(delta); f.flush(f.nav);
      expect(getLang()).toBe(selected);
      expect(f.location.href).toBe(`https://wobble.test/${selected}/?room=K7QD#/${route}`);
      expect(f.history.state).toMatchObject({ preserved: 'yes', wbNav: { index } });
    }
    f.nav.back(vi.fn()); f.flush(f.nav);
    expect(f.location.href).toBe(`https://wobble.test/${selected}/?room=K7QD#/profile`);
    expect(getLang()).toBe(selected);
    expect(f.stack).toHaveLength(count);
    expect(f.history.pushState).toHaveBeenCalledTimes(2);
    expect(f.language).toHaveBeenCalledExactlyOnceWith(initial);
  });
  it('does not revive the deferred path language when prerequisites resume', () => {
    const f = fixture(); f.visit('#/settings');
    setLang('en'); f.nav.replaceLanguage();
    f.history.replaceState(f.history.state, '', '/de/?room=K7QD#/play/local');
    f.nav.resume();
    expect(getLang()).toBe('en');
    expect(f.language).toHaveBeenCalledExactlyOnceWith('de');
    expect(f.apply).toHaveBeenLastCalledWith(new URL('https://wobble.test/de/?room=K7QD#/play/local'), 'initial');
    expect(f.location.href).toBe('https://wobble.test/en/?room=K7QD#/play/local');
    expect(f.history.pushState).toHaveBeenCalledOnce();
  });
  it('does not invalidate a queued selector save when history traverses before it settles', async () => {
    const b = browser(); let route = '#/home', finish!: () => void;
    const session = { lang: null as 'de' | 'en' | null };
    const save = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const change = createSetLanguage({ session, saveSettings: save, onAccepted: () => nav.replaceLanguage() });
    const language = vi.fn(change.applyFromUrl);
    const nav = createUrlNavigation({ ...b, route: () => route, language, apply: url => { route = url.hash; } });
    nav.start(); route = '#/settings'; nav.changed();
    const pending = change('en');
    b.history.go(-1); b.flush(nav);
    finish(); await pending;
    expect(getLang()).toBe('en');
    expect(session.lang).toBe('en');
    expect(b.location.href).toBe('https://wobble.test/en/#/home');
    expect(language).toHaveBeenCalledExactlyOnceWith('de');
    expect(save).toHaveBeenCalledOnce();
  });
});

describe('the nearest earlier entry of a kind (#3082)', () => {
  const opener = (f: ReturnType<typeof fixture>) => f.nav.previous(route => route === '/home' || route.startsWith('/news/'));
  it('finds the post over the entries between, and stops at a home entry', () => {
    const f = fixture(); f.visit('#/news/a'); f.visit('#/play/playtest'); f.visit('#/match'); f.visit('#/play/playtest');
    expect(opener(f)).toBe('/news/a');
    f.visit('#/home'); f.visit('#/play/playtest');
    expect(opener(f)).toBe('/home');
  });
  it('ignores later entries and knows nothing after a reload', () => {
    const f = fixture(); f.visit('#/play/playtest'); f.visit('#/news/a'); f.history.go(-1); f.flush(f.nav);
    expect(opener(f)).toBe('/home');
    expect(opener(fixture(false, undefined, 'https://wobble.test/de/#/play/playtest'))).toBeUndefined();
  });
});

/** The Back rules themselves are tables in destinations.test.ts; here the profile parent drives the history walk. */
describe('profile Close parent', () => {
  const facts: NavFacts = {
    href: 'https://wobble.test/', hasProfile: true, accountEnabled: true, accountReady: true, sessionUnknown: false, conn: { phase: 'idle', code: '', quick: false }, runnerLive: false,
    visible: 'm-profile', route: '/profile', matchPhase: 'menu', attract: false, mode: 'bot', settingsTarget: false,
    from: { stats: 'menu', ownProfile: 'menu', profile: 'step1', leaderboard: 'direct', playtest: null }, initialReplay: false,
  };
  const profileParent = (): string | undefined => {
    const fx = stepDestination(initDestinations({ login: null, deletion: null, hint: null }), { kind: 'back', button: 'pf-back' }, facts).effects.at(-1);
    return fx?.do === 'history-back' ? fx.parent : undefined;
  };
  it('leaves the overlay in one Close after Profil/Konto switches', () => {
    const f = fixture(); f.visit(''); f.visit('#/profile'); f.visit('#/profile/account'); f.visit('#/profile'); f.visit('#/profile/account');
    const fallback = vi.fn(), count = f.stack.length;
    f.nav.back(fallback, profileParent()); f.flush(f.nav);
    expect(new URL(f.location.href).hash).toBe('');
    expect(f.history.state).toMatchObject({ wbNav: { index: 1 } });
    expect(fallback).not.toHaveBeenCalled();
    expect(f.stack).toHaveLength(count);
  });
});
