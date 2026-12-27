import { describe, expect, it } from 'vitest';
import type { PresenceServerMsg, PresenceState } from '@wobble/shared';
import { createPresence, createPresencePasses, PRESENCE_GRACE_MS, PRESENCE_PASS_TTL_MS, type PresenceAccount, type PresenceConnection, type PresenceOptions } from '../src/presence';

// The presence registry (#2327): states reach connected friends only, two tabs are one account, offline waits for the grace time.
type Inbox = PresenceConnection & { got: PresenceServerMsg[] };
const friendMessages = (c: Inbox) => c.got.filter(m => m.t !== 'self-state');
const ownMessages = (c: Inbox) => c.got.filter(m => m.t === 'self-state');
const inbox = (): Inbox => { const got: PresenceServerMsg[] = []; return { got, send: m => { got.push(m); } }; };
const account = (id: string, friends: string[], showStatus = true): PresenceAccount => ({ accountId: id, publicId: `pub-${id}`, friends, showStatus });
const state = (id: string, s: PresenceState): PresenceServerMsg => ({ t: 'friend-state', publicId: `pub-${id}`, state: s });

function setup(options: Partial<PresenceOptions> = {}) {
  const clock = { t: 1_000_000 };
  const presence = createPresence({ now: () => clock.t, ...options });
  return { clock, presence };
}

describe('presence registry', () => {
  it('sends an authenticated aggregate state to the connecting account itself', () => {
    const { presence } = setup();
    const a = inbox();
    presence.connect(account('a', []), a);
    expect(a.got).toContainEqual({ t: 'self-state', state: 'online', showStatus: true });
  });

  it('keeps all devices in the account aggregate and restores it when the match device disconnects', () => {
    const { presence } = setup();
    const first = inbox(), second = inbox(), stranger = inbox();
    presence.connect(account('a', []), first);
    presence.connect(account('x', []), stranger);
    presence.report('a', first, 'match');
    presence.connect(account('a', []), second);
    expect(ownMessages(second)).toEqual([{ t: 'self-state', state: 'match', showStatus: true }]);
    presence.report('a', second, 'match');
    presence.report('a', first, 'online');
    expect(ownMessages(first).at(-1)).toEqual({ t: 'self-state', state: 'match', showStatus: true });
    presence.disconnect('a', second);
    expect(ownMessages(first).at(-1)).toEqual({ t: 'self-state', state: 'online', showStatus: true });
    expect(stranger.got).toEqual([{ t: 'self-state', state: 'online', showStatus: true }]);
  });

  it('broadcasts hidden status without losing the account aggregate match', () => {
    const { presence } = setup();
    const first = inbox(), second = inbox(), friend = inbox();
    presence.connect(account('b', ['a']), friend);
    presence.connect(account('a', ['b']), first);
    presence.connect(account('a', ['b']), second);
    presence.setShowStatus('a', false);
    presence.report('a', first, 'match');
    expect(ownMessages(second).at(-1)).toEqual({ t: 'self-state', state: 'match', showStatus: false });
    expect(friendMessages(friend).at(-1)).toEqual(state('a', 'offline'));
    presence.setShowStatus('a', true);
    expect(ownMessages(first).at(-1)).toEqual({ t: 'self-state', state: 'match', showStatus: true });
    expect(friendMessages(friend).at(-1)).toEqual(state('a', 'match'));
  });

  it('never broadcasts an account change that the existing state budget drops', () => {
    const { presence } = setup({ changesPerMinute: 1 });
    const a = inbox(); presence.connect(account('a', []), a);
    expect(presence.report('a', a, 'match')).toBe(true);
    expect(presence.report('a', a, 'online')).toBe(false);
    expect(ownMessages(a)).toEqual([
      { t: 'self-state', state: 'online', showStatus: true },
      { t: 'self-state', state: 'match', showStatus: true },
    ]);
  });

  it('notifies the account offline before deleting its sockets', () => {
    const { presence } = setup();
    const a = inbox(); let lastAtClose: PresenceServerMsg | undefined;
    presence.connect(account('a', []), { ...a, close: () => { lastAtClose = a.got.at(-1); } });
    presence.drop('a');
    expect(lastAtClose).toEqual({ t: 'self-state', state: 'offline', showStatus: true });
    expect(presence.connections('a')).toBe(0);
  });

  it('a friend receives the state change', () => {
    const { presence } = setup();
    const b = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b']), inbox());
    expect(friendMessages(b)).toEqual([state('a', 'online')]);
    expect(presence.stateOf('a')).toBe('online');
  });

  it('a new connection hears the friends that are already online', () => {
    const { presence } = setup();
    presence.connect(account('b', ['a']), inbox());
    const a = inbox();
    presence.connect(account('a', ['b']), a);
    expect(friendMessages(a)).toEqual([state('b', 'online')]);
    expect(a.got[0]).toEqual({ t: 'self-state', state: 'online', showStatus: true });
  });

  it('a non-friend receives nothing', () => {
    const { presence } = setup();
    const c = inbox();
    presence.connect(account('c', []), c);
    presence.connect(account('b', []), inbox());
    presence.connect(account('a', ['b']), inbox());
    expect(friendMessages(c)).toEqual([]);
  });

  it('two tabs of one account count as one', () => {
    const { clock, presence } = setup();
    const b = inbox(), tab1 = inbox(), tab2 = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b']), tab1);
    presence.connect(account('a', ['b']), tab2);
    presence.disconnect('a', tab1);
    clock.t += PRESENCE_GRACE_MS * 2;
    presence.sweep();
    expect(friendMessages(b)).toEqual([state('a', 'online')]);
    expect(presence.stateOf('a')).toBe('online');
    expect(presence.friendsOnline('b')).toBe(1);
  });

  it('offline only after the grace time', () => {
    const { clock, presence } = setup();
    const b = inbox(), a = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b']), a);
    presence.disconnect('a', a);
    clock.t += PRESENCE_GRACE_MS - 1;
    presence.sweep();
    expect(presence.stateOf('a')).toBe('online');
    expect(friendMessages(b)).toEqual([state('a', 'online')]);
    clock.t += 1;
    presence.sweep();
    expect(presence.stateOf('a')).toBe('offline');
    expect(friendMessages(b)).toEqual([state('a', 'online'), state('a', 'offline')]);
  });

  it('a reconnect inside the grace time shows no offline', () => {
    const { clock, presence } = setup();
    const b = inbox(), a = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b']), a);
    presence.disconnect('a', a);
    clock.t += PRESENCE_GRACE_MS - 5_000;
    presence.connect(account('a', ['b']), inbox());
    clock.t += PRESENCE_GRACE_MS;
    presence.sweep();
    expect(friendMessages(b)).toEqual([state('a', 'online')]);
    expect(presence.stateOf('a')).toBe('online');
  });

  it('a reconnect outside the grace time shows offline, then online', () => {
    const { clock, presence } = setup();
    const b = inbox(), a = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b']), a);
    presence.disconnect('a', a);
    clock.t += PRESENCE_GRACE_MS;
    presence.sweep();
    presence.connect(account('a', ['b']), inbox());
    expect(friendMessages(b)).toEqual([state('a', 'online'), state('a', 'offline'), state('a', 'online')]);
  });

  it('a match reports match, ending it reports online', () => {
    const { presence } = setup();
    const b = inbox(), a = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b']), a);
    expect(presence.report('a', a, 'match')).toBe(true);
    expect(presence.stateOf('a')).toBe('match');
    expect(presence.report('a', a, 'online')).toBe(true);
    expect(presence.stateOf('a')).toBe('online');
    expect(friendMessages(b)).toEqual([state('a', 'online'), state('a', 'match'), state('a', 'online')]);
  });

  it('one tab in a match puts the account in a match; closing that tab ends it', () => {
    const { presence } = setup();
    const b = inbox(), tab1 = inbox(), tab2 = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b']), tab1);
    presence.connect(account('a', ['b']), tab2);
    presence.report('a', tab1, 'match');
    presence.disconnect('a', tab1);
    expect(presence.stateOf('a')).toBe('online');
    expect(friendMessages(b)).toEqual([state('a', 'online'), state('a', 'match'), state('a', 'online')]);
  });

  it('a hidden account reads as offline to friends', () => {
    const { presence } = setup();
    const b = inbox(), a = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b'], false), a);
    presence.report('a', a, 'match');
    expect(presence.stateOf('a')).toBe('offline');
    expect(presence.friendsOnline('b')).toBe(0);
    expect(friendMessages(b)).toEqual([]);
    // A hidden account still sees its friends.
    expect(friendMessages(a)).toEqual([state('b', 'online')]);
  });

  it('the switch sends offline when turned off and the current state when turned on', () => {
    const { presence } = setup();
    const b = inbox(), a = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b']), a);
    presence.report('a', a, 'match');
    presence.setShowStatus('a', false);
    presence.setShowStatus('a', true);
    expect(friendMessages(b)).toEqual([state('a', 'online'), state('a', 'match'), state('a', 'offline'), state('a', 'match')]);
  });

  it('counts the friends that are online or in a match', () => {
    const { presence } = setup();
    presence.connect(account('a', ['b', 'c', 'd']), inbox());
    const c = inbox();
    presence.connect(account('b', ['a']), inbox());
    presence.connect(account('c', ['a']), c);
    presence.connect(account('e', []), inbox());
    presence.report('c', c, 'match');
    expect(presence.friendsOnline('a')).toBe(2);
  });

  it('drops more than the allowed status changes per minute', () => {
    const { clock, presence } = setup({ changesPerMinute: 2 });
    const b = inbox(), a = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b']), a);
    expect([presence.report('a', a, 'match'), presence.report('a', a, 'online'), presence.report('a', a, 'match')]).toEqual([true, true, false]);
    expect(presence.stateOf('a')).toBe('online');
    expect(friendMessages(b)).toEqual([state('a', 'online'), state('a', 'match'), state('a', 'online')]);
    clock.t += 60_000;
    expect(presence.report('a', a, 'match')).toBe(true);
    expect(friendMessages(b).at(-1)).toEqual(state('a', 'match'));
  });
});

describe('presence passes', () => {
  function passes() {
    const clock = { t: 1_000_000 };
    let n = 0;
    return { clock, p: createPresencePasses({ now: () => clock.t, newToken: () => `tok${n++}` }) };
  }

  it('a pass is single-use', () => {
    const { p } = passes();
    const { pass } = p.pass('a', 's1');
    expect(p.redeem(pass)).toEqual({ accountId: 'a', session: 's1' });
    expect(p.redeem(pass)).toBeNull();
  });

  it('an expired pass redeems nothing', () => {
    const { clock, p } = passes();
    const { pass, expiresAt } = p.pass('a', 's1');
    expect(expiresAt).toBe(clock.t + PRESENCE_PASS_TTL_MS);
    clock.t = expiresAt;
    expect(p.redeem(pass)).toBeNull();
  });

  it('a newer pass revokes the older one of the same account', () => {
    const { p } = passes();
    const older = p.pass('a', 's1').pass, newer = p.pass('a', 's1').pass;
    expect(p.redeem(older)).toBeNull();
    expect(p.redeem(newer)).toEqual({ accountId: 'a', session: 's1' });
  });
});

describe('the match friends may watch (#2895)', () => {
  function playing(changesPerMinute = 20) {
    const matches = new Map<string, { id: string; sim: number }>(), s = setup({ matches: () => matches, changesPerMinute });
    const a = inbox(), b = inbox(), x = inbox();
    s.presence.connect(account('a', ['b']), a); s.presence.connect(account('b', ['a']), b); s.presence.connect(account('x', []), x);
    const heard = (c: Inbox) => c.got.filter(m => m.t === 'friend-match');
    return { ...s, matches, a, b, x, heard };
  }
  const match = (id: string | null): PresenceServerMsg => ({ t: 'friend-match', publicId: 'pub-a', match: id === null ? null : { id, sim: 7 } });

  it('reaches friends once when it begins and once when it ends, however long it runs', () => {
    const { presence, matches, a, b, x, heard } = playing();
    matches.set('a', { id: 'm1', sim: 7 });
    for (let i = 0; i < 50; i++) presence.sweep();
    expect([heard(a), heard(b), heard(x)]).toEqual([[], [match('m1')], []]);
    matches.clear(); presence.sweep(); presence.sweep();
    expect(heard(b)).toEqual([match('m1'), match(null)]);
  });

  it('comes after the state on a new connection and to a new friend', () => {
    const { presence, matches, b, x, heard } = playing();
    matches.set('a', { id: 'm1', sim: 7 }); presence.sweep();
    const second = inbox(); presence.connect(account('b', ['a']), second);
    expect(friendMessages(second)).toEqual([state('a', 'online'), match('m1')]);
    presence.setFriends('x', ['a']);
    expect(heard(x)).toEqual([match('m1')]);
    presence.setFriends('x', []); matches.clear(); presence.sweep();
    expect([heard(x), heard(b).at(-1)]).toEqual([[match('m1')], match(null)]);
  });

  it('is forgotten with the status and told again when the player shows it', () => {
    const { presence, matches, b, heard } = playing();
    matches.set('a', { id: 'm1', sim: 7 }); presence.sweep();
    presence.setShowStatus('a', false); presence.setShowStatus('a', true); presence.sweep();
    expect(heard(b)).toEqual([match('m1'), match('m1')]);
  });

  it('does not flood friends when a player starts match after match, and tells the one that runs later', () => {
    const { presence, matches, b, heard, clock } = playing(3);
    for (let i = 0; i < 40; i++) { matches.set('a', { id: `m${i}`, sim: 7 }); presence.sweep(); matches.clear(); presence.sweep(); }
    expect(heard(b)).toHaveLength(6);
    matches.set('a', { id: 'last', sim: 7 }); presence.sweep(); clock.t += 60_000; presence.sweep();
    expect(heard(b).at(-1)).toEqual(match('last'));
  });
});
