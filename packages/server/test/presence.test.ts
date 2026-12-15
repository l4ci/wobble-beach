import { describe, expect, it } from 'vitest';
import type { PresenceServerMsg, PresenceState } from '@wobble/shared';
import { createPresence, createPresencePasses, PRESENCE_GRACE_MS, PRESENCE_PASS_TTL_MS, type PresenceAccount, type PresenceConnection, type PresenceOptions } from '../src/presence';

// The presence registry (#2327): states reach connected friends only, two tabs are one account, offline waits for the grace time.
type Inbox = PresenceConnection & { got: PresenceServerMsg[] };
const inbox = (): Inbox => { const got: PresenceServerMsg[] = []; return { got, send: m => { got.push(m); } }; };
const account = (id: string, friends: string[], showStatus = true): PresenceAccount => ({ accountId: id, publicId: `pub-${id}`, friends, showStatus });
const state = (id: string, s: PresenceState): PresenceServerMsg => ({ t: 'friend-state', publicId: `pub-${id}`, state: s });

function setup(options: Partial<PresenceOptions> = {}) {
  const clock = { t: 1_000_000 };
  const presence = createPresence({ now: () => clock.t, ...options });
  return { clock, presence };
}

describe('presence registry', () => {
  it('a friend receives the state change', () => {
    const { presence } = setup();
    const b = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b']), inbox());
    expect(b.got).toEqual([state('a', 'online')]);
    expect(presence.stateOf('a')).toBe('online');
  });

  it('a new connection hears the friends that are already online', () => {
    const { presence } = setup();
    presence.connect(account('b', ['a']), inbox());
    const a = inbox();
    presence.connect(account('a', ['b']), a);
    expect(a.got).toEqual([state('b', 'online')]);
  });

  it('a non-friend receives nothing', () => {
    const { presence } = setup();
    const c = inbox();
    presence.connect(account('c', []), c);
    presence.connect(account('b', []), inbox());
    presence.connect(account('a', ['b']), inbox());
    expect(c.got).toEqual([]);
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
    expect(b.got).toEqual([state('a', 'online')]);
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
    expect(b.got).toEqual([state('a', 'online')]);
    clock.t += 1;
    presence.sweep();
    expect(presence.stateOf('a')).toBe('offline');
    expect(b.got).toEqual([state('a', 'online'), state('a', 'offline')]);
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
    expect(b.got).toEqual([state('a', 'online')]);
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
    expect(b.got).toEqual([state('a', 'online'), state('a', 'offline'), state('a', 'online')]);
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
    expect(b.got).toEqual([state('a', 'online'), state('a', 'match'), state('a', 'online')]);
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
    expect(b.got).toEqual([state('a', 'online'), state('a', 'match'), state('a', 'online')]);
  });

  it('a hidden account reads as offline to friends', () => {
    const { presence } = setup();
    const b = inbox(), a = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b'], false), a);
    presence.report('a', a, 'match');
    expect(presence.stateOf('a')).toBe('offline');
    expect(presence.friendsOnline('b')).toBe(0);
    expect(b.got).toEqual([]);
    // A hidden account still sees its friends.
    expect(a.got).toEqual([state('b', 'online')]);
  });

  it('the switch sends offline when turned off and the current state when turned on', () => {
    const { presence } = setup();
    const b = inbox(), a = inbox();
    presence.connect(account('b', ['a']), b);
    presence.connect(account('a', ['b']), a);
    presence.report('a', a, 'match');
    presence.setShowStatus('a', false);
    presence.setShowStatus('a', true);
    expect(b.got).toEqual([state('a', 'online'), state('a', 'match'), state('a', 'offline'), state('a', 'match')]);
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
    expect(b.got).toEqual([state('a', 'online'), state('a', 'match'), state('a', 'online')]);
    clock.t += 60_000;
    expect(presence.report('a', a, 'match')).toBe(true);
    expect(b.got.at(-1)).toEqual(state('a', 'match'));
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
    const { pass } = p.pass('a');
    expect(p.redeem(pass)).toBe('a');
    expect(p.redeem(pass)).toBeNull();
  });

  it('an expired pass redeems nothing', () => {
    const { clock, p } = passes();
    const { pass, expiresAt } = p.pass('a');
    expect(expiresAt).toBe(clock.t + PRESENCE_PASS_TTL_MS);
    clock.t = expiresAt;
    expect(p.redeem(pass)).toBeNull();
  });

  it('a newer pass revokes the older one of the same account', () => {
    const { p } = passes();
    const older = p.pass('a').pass, newer = p.pass('a').pass;
    expect(p.redeem(older)).toBeNull();
    expect(p.redeem(newer)).toBe('a');
  });
});
