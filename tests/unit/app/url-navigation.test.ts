import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUrlNavigation } from '../../../src/app/url-navigation';
import { setLang } from '../../../src/i18n';

afterEach(() => setLang('de'));

/** Traversals are queued; each event sees the destination's actual URL and state. */
function browser() {
  const stack = [{ href: 'https://wobble.test/de/#/home', state: { preserved: 'yes' } as unknown }];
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
function fixture(retainLiveGuard = false, pauseHash?: string) {
  const b = browser();
  let route = '#/home', live = false;
  const decisions: ((leave: boolean) => void)[] = [];
  const apply = vi.fn((url: URL) => { route = url.hash; });
  const pause = vi.fn(() => { if (pauseHash) route = pauseHash; });
  const leave = vi.fn(() => { if (!retainLiveGuard) live = false; route = '#/home'; });
  const language = vi.fn(setLang);
  const beforeIntake = vi.fn(() => true);
  const nav = createUrlNavigation({ ...b, apply, route: () => route, language, beforeIntake,
    requiresLeave: (url: URL) => live && url.hash !== '#/match' && url.hash !== '#/settings',
    pause, leave, confirmLeave: (resolve: (leave: boolean) => void) => decisions.push(resolve), identity: () => live ? 42 : null,
  });
  nav.start();
  return { ...b, nav, apply, pause, leave, language, beforeIntake, decisions,
    visit(hash: string) { route = hash; nav.changed(); },
    match() { live = true; route = '#/match'; nav.changed(); },
  };
}

describe('route parsing and history transactions', () => {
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
    f.nav.back(fallback); f.flush(f.nav);
    expect(f.history.state).toMatchObject({ wbNav: { index: 0 } });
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
  it('publishes language for same-hash traversal and permits intake interception before guards', () => {
    const f = fixture(); setLang('en'); f.nav.changed(); f.history.go(-1); f.flush(f.nav);
    expect(f.language).toHaveBeenLastCalledWith('de');
    f.beforeIntake.mockReturnValue(false); f.match(); f.hash('#/setup'); f.nav.intake();
    expect(f.pause).not.toHaveBeenCalled();
  });
});
