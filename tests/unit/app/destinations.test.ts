import { describe, expect, it } from 'vitest';
import { NEWS, newestFirst } from '../../../src/data/news';
import { addressRoom, type AccountLinks, createDestinations, initDestinations, replayViewerUrl, roomCallsHost, stepDestination, type DestinationState, type NavEffect, type NavEvent, type NavFacts } from '../../../src/app/navigation/destinations';
import type { ReplayDoc } from '../../../src/storage/replay-codec';

const NONE: AccountLinks = { login: null, deletion: null, hint: null };
const at = (rest = '') => `https://wobble.test/${rest}`;
const idle = { phase: 'idle', code: '', quick: false } as const;
const waiting = (code = 'ABCD', quick = false) => ({ phase: 'waiting', code, quick }) as const;
const base: NavFacts = {
  href: at(), hasProfile: true, accountEnabled: true, accountReady: true, sessionUnknown: false, conn: idle, runnerLive: false,
  visible: 'm-step1', route: '', matchPhase: 'menu', attract: false, mode: 'bot', settingsTarget: false,
  from: { ownProfile: 'menu', profile: 'step1', leaderboard: 'direct', playtest: null }, initialReplay: false,
};
const doc = { version: 1 } as unknown as ReplayDoc;
const state = (over: { -readonly [K in keyof DestinationState]?: DestinationState[K] } = {}): DestinationState => ({ ...initDestinations(NONE), ...over });
const step = (s: DestinationState, e: NavEvent, f: Partial<NavFacts> = {}) => stepDestination(s, e, { ...base, ...f });
const intake = (url: string, source: 'initial' | 'history' = 'history', links = NONE) => ({ kind: 'intake', url, source, links }) as const;
const apply = (url: string, source: 'initial' | 'history' = 'history') => ({ kind: 'apply', url, source }) as const;
const back = (button: string) => ({ kind: 'back', button }) as const;
const kinds = (effects: NavEffect[]) => effects.map(fx => fx.do);

describe('link intake', () => {
  it('lets a plain address through untouched and forgets the boot links', () => {
    const r = step(state({ initialLinks: { login: 'boot', deletion: null, hint: null } }), intake(at('#/settings')));
    expect(r).toMatchObject({ proceed: true, effects: [] });
    expect(r.state.initialLinks).toEqual(NONE);
  });
  it('drops the room a lobby Back left in the address before anything else reads it', () => {
    const r = step(state({ discardRoomOnBack: true }), intake(at('?room=ABCD#/settings')), { hasProfile: false });
    expect(r.effects).toEqual([{ do: 'clear-room-address' }]);
    expect(r.state.discardRoomOnBack).toBe(false);
    expect(r.state.pendingDestination).toEqual({ url: at('#/settings'), source: 'history' });
  });
  it('an email link opens the Account panel, keeps only the sanitized destination and hands the token to the account', () => {
    const links = { login: 'tok', deletion: null, hint: 'h' };
    const r = step(state({ pendingSharedReplay: doc }), intake(at(), 'history', links), { route: '/settings' });
    expect(r.proceed).toBe(false);
    expect(r.effects).toEqual([{ do: 'cancel-leave' }, { do: 'hold-replay-links' }, { do: 'hold-cloud' }, { do: 'receive-links', links }, { do: 'show-account' }]);
    expect(r.state.pendingDestination).toEqual({ url: at('#/settings'), source: 'history', returnToOrigin: true });
    expect(r.state.pendingSharedReplay).toBeNull();
    expect(JSON.stringify(r.state)).not.toContain('tok');
  });
  it('a deletion link over a present match shows Settings first; the attract match is no match', () => {
    const links = { login: null, deletion: 'del', hint: null };
    expect(kinds(step(state(), intake(at(), 'history', links), { matchPhase: 'play' }).effects)).toContain('show-settings');
    expect(kinds(step(state(), intake(at(), 'history', links), { matchPhase: 'over' }).effects)).toContain('show-settings');
    for (const matchPhase of ['menu', 'tourney']) expect(kinds(step(state(), intake(at(), 'history', links), { matchPhase }).effects)).not.toContain('show-settings');
    expect(kinds(step(state(), intake(at(), 'history', links), { matchPhase: 'play', attract: true }).effects)).not.toContain('show-settings');
    const order = kinds(step(state(), intake(at(), 'history', links), { matchPhase: 'play' }).effects);
    expect(order.slice(-2)).toEqual(['show-settings', 'show-account']);
  });
  it('a different room code in the address stays an invitation; the own room is the origin', () => {
    const links = { login: 'tok', deletion: null, hint: null };
    expect(step(state(), intake(at('?room=WXYZ'), 'history', links)).state.pendingDestination).toEqual({ url: at('?room=WXYZ#/play/online'), source: 'history', returnToOrigin: false });
    expect(step(state(), intake(at('?room=ABCD'), 'history', links), { conn: waiting(), route: '/settings' }).state.pendingDestination)
      .toEqual({ url: at('?room=ABCD#/settings'), source: 'history', returnToOrigin: true });
  });
  it('the boot intake reads the boot links, goes home and receives no token twice', () => {
    const r = step(state({ initialLinks: { login: 'boot', deletion: null, hint: null } }), intake(at(), 'initial'), { route: '/settings' });
    expect(r.proceed).toBe(false);
    expect(r.state.pendingDestination).toEqual({ url: at(), source: 'initial', returnToOrigin: false });
    expect(kinds(r.effects)).not.toContain('receive-links');
  });
  it('keeps a screen route the link names, and an earlier deferred destination', () => {
    const links = { login: 'tok', deletion: null, hint: null };
    expect(step(state(), intake(at('#/quests'), 'history', links)).state.pendingDestination).toEqual({ url: at('#/quests'), source: 'history', returnToOrigin: false });
    const kept = { url: at('#/me'), source: 'initial' as const };
    expect(step(state({ pendingDestination: kept }), intake(at(), 'history', links)).state.pendingDestination).toBe(kept);
  });
  it('reads the destination after the replay token is held back', () => {
    const r = step(state(), intake(at('#/play&replay=r1'), 'history', { login: 'tok', deletion: null, hint: null }), { route: '/settings' });
    expect(r.state.pendingDestination).toEqual({ url: at('#/settings'), source: 'history', returnToOrigin: true });
  });
  it('ignores account links while the account is off', () => {
    const r = step(state(), intake(at(), 'history', { login: 'tok', deletion: null, hint: null }), { accountEnabled: false });
    expect(r).toMatchObject({ proceed: true, effects: [] });
  });
  it('opens a replay link (boot token first) and stops the intake', () => {
    expect(step(state(), intake(at('#replay=r1'), 'initial'), { initialReplay: true })).toMatchObject({ proceed: false, effects: [{ do: 'open-replay-link', from: 'initial' }, { do: 'cancel-leave' }] });
    expect(step(state(), intake(at('#replay=r1'))).effects).toEqual([{ do: 'open-replay-link', from: 'address' }, { do: 'cancel-leave' }]);
    expect(step(state(), intake(at('#replay=r1')), { initialReplay: true }).effects[0]).toEqual({ do: 'open-replay-link', from: 'address' });
  });
  it('lets a verified shared replay reach its viewer even before a profile exists', () => {
    expect(step(state({ pendingSharedReplay: doc }), intake(at('#/replays/view')), { hasProfile: false })).toMatchObject({ proceed: true, effects: [], state: { pendingDestination: null } });
  });
  it('holds the Admin entry until the account is ready', () => {
    const r = step(state(), intake(at('#/admin'), 'initial'), { accountReady: false });
    expect(r).toMatchObject({ proceed: false, effects: [], state: { pendingSession: at('#/admin') } });
    expect(step(state(), intake(at('#/admin'), 'initial')).proceed).toBe(true);
    expect(step(state(), intake(at('?room=ABCD#/admin'), 'initial'), { accountReady: false }).state.pendingSession).toBeNull();
  });
  // #2521: the session decides Friends, so a first load waits for it like Admin. Signed-in and guest outcomes after the resume: screen-routes.test.ts.
  it.each(['#/friends', '#/profile/invite'])('holds a first-load Friends address until the account is ready: %s', hash => {
    const held = step(state(), intake(at(hash), 'initial'), { accountReady: false });
    expect(held).toMatchObject({ proceed: false, effects: [], state: { pendingSession: at(hash) } });
    const ready = step(held.state, { kind: 'account-ready' });
    expect(ready.effects).toEqual([{ do: 'replace-address', url: at(hash) }, { do: 'resume' }]);
    expect(ready.state.pendingSession).toBeNull();
  });
  it('routes a first-load Friends address at once without accounts or once the account is known', () => {
    for (const facts of [{ accountEnabled: false, accountReady: false }, { accountReady: true }]) {
      const r = step(state(), intake(at('#/friends'), 'initial'), facts);
      expect(r).toMatchObject({ proceed: true, effects: [], state: { pendingSession: null } });
    }
  });
  // #2520: a failed boot read leaves who plays unknown; the entry stays held through account-ready and resumes on a later answer.
  it('keeps a held entry through a failed boot read and resumes once a later read answers', () => {
    const held = step(state(), intake(at('#/friends'), 'initial'), { accountReady: false });
    const failed = step(held.state, { kind: 'account-ready' }, { sessionUnknown: true });
    expect(failed).toMatchObject({ effects: [], state: { pendingSession: at('#/friends') } });
    const answered = step(failed.state, { kind: 'account-ready' });
    expect(answered.effects).toEqual([{ do: 'replace-address', url: at('#/friends') }, { do: 'resume' }]);
    expect(step(answered.state, { kind: 'account-ready' }).effects).toEqual([]);
  });
  it('holds a first-load address while the session is unknown, and resumes nothing before the account is ready', () => {
    expect(step(state(), intake(at('#/friends'), 'initial'), { sessionUnknown: true })).toMatchObject({ proceed: false, state: { pendingSession: at('#/friends') } });
    expect(step(state(), intake(at('#/friends'), 'initial'), { sessionUnknown: true, accountEnabled: false }).proceed).toBe(true);
    expect(step(state({ pendingSession: at('#/friends') }), { kind: 'account-ready' }, { accountReady: false }).effects).toEqual([]);
  });
  // Relay review: only the first-load address waits; later navigation routes with the session as it is then.
  it('routes every later navigation at once, even while a session read failed', () => {
    const booted = step(state(), intake(at(''), 'initial'), { sessionUnknown: true });
    expect(booted.state.firstLoad).toBe(false);
    for (const hash of ['#/friends', '#/admin']) {
      expect(step(booted.state, intake(at(hash)), { sessionUnknown: true })).toMatchObject({ proceed: true, state: { pendingSession: null } });
      expect(step(booted.state, intake(at(hash), 'initial'), { sessionUnknown: true }).proceed).toBe(true);
    }
    const acted = stepDestination(state(), { kind: 'user-acted' });
    expect(step(acted.state, intake(at('#/friends'), 'initial'), { accountReady: false }).proceed).toBe(true);
  });
  it('never holds the resumed intake again', () => {
    const held = step(state(), intake(at('#/friends'), 'initial'), { accountReady: false });
    const resumed = step(held.state, { kind: 'account-ready', failed: true }, { accountReady: false });
    expect(resumed.effects.map(fx => fx.do)).toEqual(['replace-address', 'resume']);
    expect(step(resumed.state, intake(at('#/friends'), 'initial'), { accountReady: false }).proceed).toBe(true);
  });
  it('a start that threw resolves the held entry unless a session retry is pending', () => {
    const held = step(state(), intake(at('#/friends'), 'initial'), { accountReady: false });
    expect(step(held.state, { kind: 'account-ready', failed: true }, { accountReady: false, sessionUnknown: true })).toMatchObject({ effects: [], state: { pendingSession: at('#/friends') } });
    expect(step(held.state, { kind: 'account-ready', failed: true }, { accountReady: false }).effects).toEqual([{ do: 'replace-address', url: at('#/friends') }, { do: 'resume' }]);
  });
  it('without a profile the onboarding comes first: nothing is held, the destination waits for the profile', () => {
    const r = step(state(), intake(at('#/friends'), 'initial'), { hasProfile: false, sessionUnknown: true });
    expect(r).toMatchObject({ proceed: true, state: { pendingSession: null, pendingDestination: { url: at('#/friends'), source: 'initial' } } });
  });
  it('holds no address the session does not decide', () => {
    for (const hash of ['#/leaderboard', '#/profile/account', '#/quests', '#/replays', '#/profile/achievements', '#/inventory']) {
      expect(step(state(), intake(at(hash), 'initial'), { accountReady: false }).proceed).toBe(true);
    }
  });
  it('defers every destination but the onboarding until a profile exists', () => {
    expect(step(state(), intake(at('#/quests')), { hasProfile: false }).state.pendingDestination).toEqual({ url: at('#/quests'), source: 'history' });
    expect(step(state(), intake(at('#/onboarding')), { hasProfile: false }).state.pendingDestination).toBeNull();
  });
});

describe('destination apply', () => {
  it('opens a verified shared replay from the start menu, leaving any room', () => {
    const r = step(state({ pendingSharedReplay: doc, offeredRoom: 'ABCD', pendingDestination: { url: at(), source: 'initial' } }), apply(at('#/replays/view')));
    expect(r.effects).toEqual([{ do: 'cancel-replay-links' }, { do: 'drop-online-service' }, { do: 'clear-room-address' }, { do: 'main-menu' }, { do: 'open-replay', doc }]);
    expect(r.state).toMatchObject({ pendingSharedReplay: null, offeredRoom: null, pendingDestination: null });
  });
  it('routes with the resumed source once, and without a profile routes as is', () => {
    const r = step(state({ resumedSource: 'initial', pendingSharedReplay: doc }), apply(at('#/quests')));
    expect(r.effects).toEqual([{ do: 'cancel-replay-links' }, { do: 'route', url: at('#/quests'), source: 'initial' }]);
    expect(r.state).toMatchObject({ resumedSource: null, pendingSharedReplay: null });
    expect(step(state(), apply(at('?room=ABCD')), { hasProfile: false }).effects).toEqual([{ do: 'cancel-replay-links' }, { do: 'route', url: at('?room=ABCD'), source: 'history' }]);
  });
  it('joins a room link on first load from the lobby side', () => {
    const r = step(state({ offeredRoom: 'ABCD' }), apply(at('?room=ABCD'), 'initial'));
    expect(r.effects).toEqual([{ do: 'cancel-replay-links' }, { do: 'join-room', code: 'ABCD' }]);
    expect(r.state.offeredRoom).toBeNull();
  });
  it('leaves a pre-match room for an unrelated screen', () => {
    const r = step(state({ offeredRoom: 'WXYZ' }), apply(at('#/profile')), { conn: waiting() });
    expect(r.effects).toEqual([{ do: 'cancel-replay-links' }, { do: 'leave-room' }, { do: 'route', url: at('#/profile'), source: 'history' }]);
    expect(r.state.offeredRoom).toBeNull();
  });
  it('keeps the room for Settings, Account, status and Quests, and while a match runs', () => {
    for (const p of ['/settings', '/account', '/profile/account', '/play/online/status', '/quests']) {
      expect(kinds(step(state(), apply(at(`#${p}`)), { conn: waiting() }).effects)).not.toContain('leave-room');
    }
    expect(kinds(step(state(), apply(at('#/profile')), { conn: waiting(), runnerLive: true }).effects)).not.toContain('leave-room');
    expect(kinds(step(state(), apply(at('#/profile')), { conn: idle }).effects)).not.toContain('leave-room');
  });
  it('keeps a code room on the way to the friends screen, and ends a quick search there (#3248)', () => {
    expect(kinds(step(state(), apply(at('#/friends')), { conn: waiting() }).effects)).not.toContain('leave-room');
    expect(kinds(step(state(), apply(at('#/friends')), { conn: { ...waiting(), quick: true } }).effects)).toContain('leave-room');
  });
  it('treats the step back from Quests to the list that opened it as no departure', () => {
    for (const p of ['', '/match/bot/pause']) expect(kinds(step(state(), apply(at(`#${p}`)), { conn: waiting('WXYZ'), visible: 'm-quests-screen' }).effects)).not.toContain('leave-room');
    expect(kinds(step(state(), apply(at('#/profile')), { conn: waiting(), visible: 'm-quests-screen' }).effects)).toContain('leave-room');
    expect(kinds(step(state(), apply(at('')), { conn: waiting('WXYZ'), visible: 'm-profile' }).effects)).toContain('leave-room');
  });
  it('offers a foreign room in the lobby', () => {
    for (const hash of ['', '#/play/online', '#/match/online']) {
      const r = step(state(), apply(at(`?room=ABCD${hash}`)));
      expect(r.effects).toEqual([{ do: 'cancel-replay-links' }, { do: 'route', url: at('?room=ABCD#/play/online'), source: 'history' }, { do: 'fill-room-code', code: 'ABCD' }]);
      expect(r.state.offeredRoom).toBe('ABCD');
    }
  });
  it('drops a foreign room from the address on another screen', () => {
    expect(step(state(), apply(at('?room=ABCD#/settings'))).effects).toEqual([{ do: 'cancel-replay-links' }, { do: 'clear-room-address' }, { do: 'route', url: at('?room=ABCD#/settings'), source: 'history' }]);
  });
  it('shows the own room on its status board; a quick seat, a failed or an idle link is no own room', () => {
    for (const hash of ['', '#/play/online']) {
      expect(step(state(), apply(at(`?room=ABCD${hash}`)), { conn: waiting() }).effects).toEqual([{ do: 'cancel-replay-links' }, { do: 'route', url: at('?room=ABCD#/play/online/status'), source: 'history' }]);
    }
    for (const conn of [waiting('ABCD', true), { ...waiting(), phase: 'failed' } as const, waiting('WXYZ')]) {
      expect(kinds(step(state(), apply(at('?room=ABCD')), { conn }).effects)).toContain('fill-room-code');
    }
  });
  it('sends an unusable room code to the lobby with a notice', () => {
    expect(step(state(), apply(at('?room=xx#/play'))).effects).toEqual([
      { do: 'cancel-replay-links' }, { do: 'clear-room-address' }, { do: 'route', url: at('?room=xx#/play/online'), source: 'history' }, { do: 'notice', key: 'screens.navigation.unavailable' },
    ]);
  });
  it('forgets an offered room after routing to an address without one', () => {
    expect(step(state({ offeredRoom: 'ABCD' }), apply(at('#/quests'))).effects).toEqual([{ do: 'cancel-replay-links' }, { do: 'route', url: at('#/quests'), source: 'history' }, { do: 'forget-offer' }]);
  });
});

describe('Back', () => {
  const parentOf = (button: string, f: Partial<NavFacts> = {}, s = state()) => {
    const fx = step(s, back(button), f).effects.at(-1);
    return fx?.do === 'history-back' ? fx.parent : 'no history-back';
  };
  it.each([['step1', ''], ['step2', '/play/bot'], ['tour', '/play/tournament'], ['card', '/me']] as const)('sends Profile Close from %s to the opener route', (profile, route) => {
    expect(parentOf('pf-back', { from: { ...base.from, profile } })).toBe(route);
  });
  it('names the local match setup for two players', () => {
    expect(parentOf('pf-back', { mode: '2p', from: { ...base.from, profile: 'step2' } })).toBe('/play/local');
    expect(parentOf('me-back', { mode: '2p', from: { ...base.from, ownProfile: 'pause' } })).toBe('/match/local/pause');
  });
  it('keeps one-step Back when a profile close rule applies', () => {
    for (const f of [{ hasProfile: false }, { settingsTarget: true }, { matchPhase: 'play' }, { matchPhase: 'tourney' }]) expect(parentOf('pf-back', f)).toBeUndefined();
  });
  it.each([['pause', '/match/bot/pause'], ['menu', '']] as const)('sends the X of My profile opened from %s to %s', (from, route) => {
    expect(parentOf('me-back', { from: { ...base.from, ownProfile: from } })).toBe(route);
  });
  it.each([['menu', ''], ['direct', '/play/online']] as const)('sends leaderboard Back opened from %s to %s', (leaderboard, route) => {
    expect(parentOf('lb-back', { from: { ...base.from, leaderboard } })).toBe(route);
  });
  it('sends news Close home and other Backs one step', () => {
    expect(parentOf('m-news-back')).toBe('');
    expect(step(state({ discardRoomOnBack: true }), back('ol-back')).effects).toEqual([{ do: 'history-back', parent: undefined, fallback: 'click' }]);
  });
  it('the X of a tournament between devices returns to the play screen over the matches played in it (#2892)', () => {
    expect(parentOf('m-replays-back'), 'Watch leads home over every match watched from it (#3081)').toBe('');
    expect(parentOf('cup-back')).toBe('/play');
    expect(parentOf('cup-back', { cupInside: true }), 'the form and a room that waits lead to the list').toBe('/t');
    expect(parentOf('pt-back', { from: { ...base.from, playtest: 'v0-38-0' } }), 'over its matches to the post that opened it (#3082)').toBe('/news/v0-38-0');
    expect(parentOf('pt-back', { from: { ...base.from, playtest: 'panel' } }), 'to the PLAY panel it was started from (#3084)').toBe('/play');
    expect(parentOf('pt-back'), 'without a known post to the newest one').toBe(`/news/${newestFirst(NEWS)[0].id}`);
  });
  it('a match of a tournament keeps its connection while the player looks around; another one does not (#2892)', () => {
    const leaves = (bracketMatch: boolean) => kinds(step(state(), apply(at('#/profile')), { conn: waiting(), bracketMatch }).effects).includes('leave-room');
    expect([leaves(true), leaves(false)]).toEqual([false, true]);
  });
  it('Back from the status board leaves the room and drops it from the address for good', () => {
    const r = step(state({ offeredRoom: 'ABCD', pendingDestination: { url: at(), source: 'initial' } }), back('os-back'));
    expect(r.effects).toEqual([{ do: 'leave-room' }, { do: 'clear-room-address' }, { do: 'history-back', parent: undefined, fallback: 'click' }]);
    expect(r.state).toMatchObject({ offeredRoom: null, pendingDestination: null, discardRoomOnBack: true });
  });
  it('profile Close over a same-tab email link walks back to the origin entry', () => {
    const r = step(state({ pendingDestination: { url: at('#/settings'), source: 'history', returnToOrigin: true } }), back('pf-back'));
    expect(r.effects).toEqual([{ do: 'history-back', fallback: 'close-profile' }]);
    expect(r.state.pendingDestination).toBeNull();
  });
  it('profile Close over another deferred link resumes it', () => {
    const r = step(state({ pendingDestination: { url: at('#/quests'), source: 'initial' } }), back('pf-back'));
    expect(r.effects).toEqual([{ do: 'leave-profile' }, { do: 'drop-first-match' }, { do: 'replace-address', url: at('#/quests') }, { do: 'resume' }]);
  });
  it('the fallback of a click Back keeps the room in the address', () => {
    expect(stepDestination(state({ discardRoomOnBack: true }), { kind: 'back-fallback' }).state.discardRoomOnBack).toBe(false);
  });
});

describe('profile close and resume', () => {
  const close = (s: DestinationState, f: Partial<NavFacts> = {}) => step(s, { kind: 'close-profile' }, f);
  it('orders link, onboarding, Settings (target or live match), opener', () => {
    expect(kinds(close(state({ pendingDestination: { url: at(), source: 'initial' } }), { hasProfile: false }).effects)).toEqual(['leave-profile', 'show-start']);
    expect(close(state(), { hasProfile: false }).effects).toEqual([{ do: 'leave-profile' }, { do: 'show-onboarding' }]);
    expect(close(state(), { settingsTarget: true }).effects).toEqual([{ do: 'leave-profile' }, { do: 'settings-back' }]);
    expect(close(state(), { matchPhase: 'play' }).effects).toEqual([{ do: 'leave-profile' }, { do: 'settings-back' }]);
    expect(close(state()).effects).toEqual([{ do: 'close-profile' }]);
  });
  it('without a profile a waiting boot replay wins over the start menu', () => {
    const r = close(state({ pendingDestination: { url: at(), source: 'initial' } }), { hasProfile: false, initialReplay: true });
    expect(r.effects).toEqual([{ do: 'leave-profile' }, { do: 'open-replay-link', from: 'initial' }]);
    expect(r.state.pendingDestination).toBeNull();
    expect(close(state({ pendingDestination: { url: at(), source: 'initial' } }), { hasProfile: false }).state.pendingDestination).not.toBeNull();
  });
  it('finished onboarding resumes the deferred link; a link replaces the first match, a plain start keeps it', () => {
    const resume = (url: string) => step(state({ pendingDestination: { url, source: 'history' } }), { kind: 'profile-ready' });
    expect(resume(at('?room=ABCD')).effects).toEqual([{ do: 'drop-first-match' }, { do: 'replace-address', url: at('?room=ABCD') }, { do: 'resume' }]);
    for (const url of [at(), at('#'), at('#/')]) expect(kinds(resume(url).effects)).toEqual(['replace-address', 'resume']);
    expect(resume(at('#/quests')).state).toMatchObject({ pendingDestination: null, resumedSource: 'history' });
    expect(step(state({ pendingDestination: { url: at(), source: 'history' } }), { kind: 'profile-ready' }, { hasProfile: false }).effects).toEqual([]);
    expect(step(state(), { kind: 'profile-ready' }).effects).toEqual([]);
  });
});

describe('other events', () => {
  it('a ready account opens the held Admin entry', () => {
    const r = step(state({ pendingSession: at('#/admin') }), { kind: 'account-ready' });
    expect(r.effects).toEqual([{ do: 'replace-address', url: at('#/admin') }, { do: 'resume' }]);
    expect(r.state.pendingSession).toBeNull();
    expect(step(state(), { kind: 'account-ready' }).effects).toEqual([]);
  });
  it('a verified shared replay replaces the address with the viewer and takes the intake', () => {
    const r = step(state(), { kind: 'shared-replay', doc }, { href: at('?room=ABCD#/quests') });
    expect(r.effects).toEqual([{ do: 'replace-address', url: at('?room=ABCD#/replays/view') }, { do: 'intake' }]);
    expect(r.state.pendingSharedReplay).toBe(doc);
    expect(replayViewerUrl(at('#/x')).href).toBe(at('#/replays/view'));
  });
  it('quiet events', () => {
    expect(stepDestination(state({ pendingSession: at('#/admin') }), { kind: 'user-acted' }).state.pendingSession).toBeNull();
    expect(stepDestination(state({ offeredRoom: 'ABCD' }), { kind: 'offer-dropped' }).state.offeredRoom).toBeNull();
    expect(stepDestination(state({ pendingSharedReplay: doc }), { kind: 'leave-declined' }).state.pendingSharedReplay).toBeNull();
    const r = stepDestination(state({ offeredRoom: 'ABCD', pendingDestination: { url: at(), source: 'initial' } }), { kind: 'leave-accepted' });
    expect(r.effects).toEqual([{ do: 'leave-room' }, { do: 'main-menu' }]);
    expect(r.state).toMatchObject({ offeredRoom: null, pendingDestination: null });
  });
  it('the address shows the deferred link room, else the offered one', () => {
    expect(addressRoom(state({ offeredRoom: 'WXYZ' }))).toBe('WXYZ');
    expect(addressRoom(state({ offeredRoom: 'WXYZ', pendingDestination: { url: at('?room=ABCD'), source: 'initial' } }))).toBe('ABCD');
    expect(addressRoom(state({ offeredRoom: 'WXYZ', pendingDestination: { url: at(), source: 'initial' } }))).toBeNull();
  });
});

describe('dispatch', () => {
  it('commits the state, then runs effects strictly in order: the address replace comes before the resume', () => {
    const d = createDestinations(NONE);
    d.dispatch(intake(at('#/quests')), { ...base, hasProfile: false }, () => {});
    const seen: string[] = [];
    d.dispatch({ kind: 'profile-ready' }, base, fx => {
      seen.push(fx.do);
      if (fx.do === 'resume') expect(d.view).toMatchObject({ pendingDestination: null, resumedSource: 'history' });
    });
    expect(seen).toEqual(['drop-first-match', 'replace-address', 'resume']);
  });
  it('an effect may dispatch again and the outer effects continue after it', () => {
    const d = createDestinations(NONE);
    const seen: string[] = [];
    d.dispatch(back('os-back'), base, fx => {
      seen.push(fx.do);
      if (fx.do === 'history-back') d.dispatch({ kind: 'back-fallback' });
    });
    expect(seen).toEqual(['leave-room', 'clear-room-address', 'history-back']);
    expect(d.view.discardRoomOnBack).toBe(false);
  });
});

describe('3248 somebody joins while the host looks elsewhere', () => {
  const conn = (over: object = {}) => ({ phase: 'found', role: 'host', code: 'ABCD', quick: false, ...over }) as Parameters<typeof roomCallsHost>[1]['conn'];
  it('calls the host back from the friends list, a profile and Settings, once', () => {
    for (const screen of ['m-friends', 'm-player', 'm-settings']) expect(roomCallsHost('waiting', { conn: conn(), phase: 'idle' }, screen), screen).toBe(true);
    expect(roomCallsHost('connecting', { conn: conn(), phase: 'playing' }, 'm-settings')).toBe(false);   // back in the match after a reload
    expect(roomCallsHost('found', { conn: conn(), phase: 'idle' }, 'm-friends')).toBe(false);
    expect(roomCallsHost('waiting', { conn: conn(), phase: 'idle' }, 'm-online-status')).toBe(false);
    expect(roomCallsHost('waiting', { conn: conn({ role: 'guest' }), phase: 'idle' }, 'm-friends')).toBe(false);
    expect(roomCallsHost('waiting', { conn: conn({ quick: true }), phase: 'idle' }, 'm-friends')).toBe(false);
  });

  it('keeps a code room open on a profile from the friends list, and ends a search there', () => {
    const leaves = (quick: boolean) => step(state(), apply(at('#/p/AbCdEfGhIjKlMnOpQrStUv')), { conn: { phase: 'waiting', code: 'ABCD', quick } }).effects.some(e => e.do === 'leave-room');
    expect(leaves(false)).toBe(false);
    expect(leaves(true)).toBe(true);
  });
});
