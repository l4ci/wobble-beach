import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, PRESENCE_MAX_BYTES, encodeChallengeRules, parsePresenceServerMsg, type ChallengeClientMsg, type ChallengeServerMsg, type PresenceServerMsg } from '@wobble/shared';
import { createPresence, type PresenceConnection } from '../src/presence';
import { createRooms, type Member } from '../src/rooms';

function setup() {
  let time = 0;
  const rooms = createRooms({ now: () => time, idleMs: 120_000 });
  const presence = createPresence({ now: () => time, rooms });
  const tabs: Record<string, PresenceConnection & { got: PresenceServerMsg[] }> = {};
  const add = (id: string, key = id, friends = ['a', 'b', 'c'].filter(x => x !== id)) => {
    const got: PresenceServerMsg[] = [];
    const tab = { got, send: (msg: PresenceServerMsg) => { got.push(msg); } };
    tabs[key] = tab;
    presence.connect({ accountId: id, publicId: id.repeat(22), showStatus: true, friends }, tab);
    return tab;
  };
  for (const id of ['a', 'b', 'c']) add(id);
  const action = (id: string, msg: ChallengeClientMsg, key = id) => presence.challenge(id, tabs[key]!, msg);
  const messages = (key: string) => tabs[key]!.got.filter((m): m is ChallengeServerMsg => m.t.startsWith('challenge-'));
  const offer = (key = 'b') => { const m = messages(key).find(m => m.t === 'challenge-offer'); if (!m || m.t !== 'challenge-offer') throw new Error('missing offer'); return m; };
  const send = (from = 'a', to = 'b', key = from) => action(from, { t: 'challenge-send', publicId: to.repeat(22) }, key);
  return { rooms, presence, tabs, add, action, messages, offer, send, at: (at: number) => { time = at; } };
}
const member = (): Member => ({ send() {} });

describe('friend challenges', () => {
  it('holds a declined receiver busy for 20000ms for other challengers without charging their send budget', () => {
    const w = setup(); w.send();
    w.action('b', { t: 'challenge-answer', id: w.offer().id, accept: false });
    w.send('c', 'b');
    expect(w.messages('c').at(-1)).toEqual({ t: 'challenge-error', reason: 'busy' });
    w.at(19_999); w.send('c', 'b');
    expect(w.messages('c').at(-1)).toEqual({ t: 'challenge-error', reason: 'busy' });
    w.at(20_000); w.send('c', 'b');
    expect(w.messages('c').at(-1)?.t).toBe('challenge-pending');
  });

  describe('2570 the declined challenger waits 2 minutes', () => {
    const decline = (w: ReturnType<typeof setup>, from = 'a', to = 'b') => {
      w.send(from, to);
      w.action(to, { t: 'challenge-answer', id: w.offer(to).id, accept: false });
    };
    const last = (w: ReturnType<typeof setup>, key: string) => w.messages(key).at(-1);

    it('AC-1 refuses the declined challenger with the existing busy reason until 2 minutes pass', () => {
      const w = setup(); decline(w);
      w.at(20_000); w.send();
      expect(last(w, 'a')).toEqual({ t: 'challenge-error', reason: 'busy' });
      w.at(119_999); w.send();
      expect(last(w, 'a')).toEqual({ t: 'challenge-error', reason: 'busy' });
      expect(w.messages('b').filter(m => m.t === 'challenge-offer')).toHaveLength(1);
    });

    it('AC-2 lets a third friend challenge the decliner after 20 seconds', () => {
      const w = setup(); decline(w);
      w.at(20_000); w.send('c', 'b');
      expect(last(w, 'c')?.t).toBe('challenge-pending');
    });

    it('AC-3 lets the decliner challenge the declined friend at once', () => {
      const w = setup(); decline(w);
      w.at(20_000); w.send('b', 'a');
      expect(last(w, 'b')?.t).toBe('challenge-pending');
    });

    it('AC-4 lets the declined challenger ask again after 2 minutes', () => {
      const w = setup(); decline(w);
      w.at(120_000); w.send();
      expect(last(w, 'a')?.t).toBe('challenge-pending');
    });

    it.each(['timeout', 'cancel'] as const)('AC-5 a %s starts no 2 minute pause', how => {
      const w = setup(); w.send();
      if (how === 'cancel') w.action('a', { t: 'challenge-cancel', id: (last(w, 'a') as { id: string }).id });
      else { w.at(20_000); w.presence.sweep(); }
      w.at(20_000); w.send();
      expect(last(w, 'a')?.t).toBe('challenge-pending');
    });

    it('AC-6 an automatic decline is the same answer message and starts the same pause', () => {
      const w = setup(); w.send();
      const msg: ChallengeClientMsg = { t: 'challenge-answer', id: w.offer().id, accept: false };
      // The game sends exactly the pressed message for an automatic decline: only these keys exist on the wire.
      expect(Object.keys(msg).sort()).toEqual(['accept', 'id', 't']);
      w.action('b', msg);
      w.at(60_000); w.send();
      expect(last(w, 'a')).toEqual({ t: 'challenge-error', reason: 'busy' });
    });

    it('keeps the pause across a reconnect of either player', () => {
      const w = setup(); decline(w);
      w.presence.disconnect('a', w.tabs.a!); w.add('a');
      w.presence.disconnect('b', w.tabs.b!); w.add('b');
      w.at(60_000); w.send();
      expect(last(w, 'a')).toEqual({ t: 'challenge-error', reason: 'busy' });
    });

    it('removes the pair entry once the pause is over', () => {
      const w = setup(); decline(w);
      expect(w.presence.challengePauses()).toBe(1);
      w.at(119_999); w.presence.sweep();
      expect(w.presence.challengePauses()).toBe(1);
      w.at(120_000); w.presence.sweep();
      expect(w.presence.challengePauses()).toBe(0);
    });
  });

  it("tells the sender, not the friend, is blocked when the sender's own unclaimed room holds the pair", () => {
    const w = setup(); w.send();
    w.action('b', { t: 'challenge-answer', id: w.offer().id, accept: true });
    // The guest never joins. a asks a third friend: a's own room blocks it, so the reason must not read as c being busy.
    w.send('a', 'c');
    expect(w.messages('a').at(-1)).toEqual({ t: 'challenge-error', reason: 'unavailable' });
    // c asking a or b is still a busy friend.
    w.send('c', 'a'); w.send('c', 'b');
    expect(w.messages('c')).toEqual([{ t: 'challenge-error', reason: 'busy' }, { t: 'challenge-error', reason: 'busy' }]);
    // Same wire shape as before, so it fits the 256 byte cap and an old client parses it.
    const wire = JSON.stringify(w.messages('a').at(-1));
    expect(wire.length).toBeLessThanOrEqual(PRESENCE_MAX_BYTES);
    expect(parsePresenceServerMsg(wire)).toEqual({ t: 'challenge-error', reason: 'unavailable' });
  });

  it('does not let match reports cycle an unclaimed reservation for either account', () => {
    const w = setup(); w.send();
    w.action('b', { t: 'challenge-answer', id: w.offer().id, accept: true });
    for (const id of ['a', 'b']) {
      w.presence.report(id, w.tabs[id]!, 'match');
      w.presence.report(id, w.tabs[id]!, 'online');
    }
    w.send();
    expect(w.messages('a').at(-1)).toEqual({ t: 'challenge-error', reason: 'unavailable' });
    w.send('c', 'b');
    expect(w.messages('c').at(-1)).toEqual({ t: 'challenge-error', reason: 'busy' });
    expect(w.rooms.size).toBe(1);
  });

  it('a declined receiver can still initiate five challenges during their incoming cooldown', () => {
    const w = setup(); w.send();
    w.action('b', { t: 'challenge-answer', id: w.offer().id, accept: false });
    for (let i = 0; i < 5; i++) {
      w.send('b', 'a');
      const p = w.messages('b').at(-1);
      expect(p?.t).toBe('challenge-pending');
      if (p?.t !== 'challenge-pending') throw new Error('receiver send budget was charged');
      w.action('b', { t: 'challenge-cancel', id: p.id });
    }
    expect(w.messages('b').filter(m => m.t === 'challenge-pending')).toHaveLength(5);
  });

  it('late authoritative sends recheck a receiver cooldown established while reads were pending', () => {
    const w = setup();
    const late = w.presence.prepareChallenge('c', w.tabs.c!, { t: 'challenge-send', publicId: 'b'.repeat(22) });
    expect(late).not.toBeNull();
    w.send(); w.action('b', { t: 'challenge-answer', id: w.offer().id, accept: false });
    late!.complete(true);
    expect(w.messages('c')).toEqual([{ t: 'challenge-error', reason: 'busy' }]);
    expect(w.messages('b').filter(m => m.t === 'challenge-offer')).toHaveLength(1);
  });

  it('an account reservation acquired during acceptance reads wins before room creation', () => {
    const w = setup(); w.send();
    const check = w.presence.prepareChallenge('b', w.tabs.b!, { t: 'challenge-answer', id: w.offer().id, accept: true });
    expect(w.rooms.reserveChallenge(['a', 'c'])).not.toHaveProperty('error');
    check!.complete(true);
    expect(w.messages('a').at(-1)).toEqual({ t: 'challenge-ended', id: w.offer().id, reason: 'busy' });
    expect(w.rooms.size).toBe(1);
    expect(w.messages('a').some(m => m.t === 'challenge-accepted')).toBe(false);
  });

  it.each([true, false])('the first completed accept/cancel decision wins (cancel first: %s)', cancelFirst => {
    const w = setup(); w.send(); const id = w.offer().id;
    const check = w.presence.prepareChallenge('b', w.tabs.b!, { t: 'challenge-answer', id, accept: true });
    if (cancelFirst) w.action('a', { t: 'challenge-cancel', id });
    check!.complete(true);
    if (!cancelFirst) w.action('a', { t: 'challenge-cancel', id });
    check!.complete(true);
    expect(w.rooms.size).toBe(cancelFirst ? 0 : 1);
    for (const key of ['a', 'b']) {
      const results = w.messages(key).filter(m => m.t === 'challenge-ended' || m.t === 'challenge-accepted');
      expect(results).toHaveLength(1);
      expect(results[0]?.t).toBe(cancelFirst ? 'challenge-ended' : 'challenge-accepted');
      if (cancelFirst) expect(results[0]).toMatchObject({ reason: 'cancelled' });
    }
  });

  it('reservation expiry releases a pair despite repeated presence match reports', () => {
    const w = setup(); w.send(); w.action('b', { t: 'challenge-answer', id: w.offer().id, accept: true });
    for (const id of ['a', 'b']) { w.presence.report(id, w.tabs[id]!, 'match'); w.presence.report(id, w.tabs[id]!, 'online'); }
    w.at(59_999); w.send();
    expect(w.messages('a').at(-1)).toEqual({ t: 'challenge-error', reason: 'unavailable' });
    w.at(60_000); w.send();
    expect(w.messages('a').at(-1)?.t).toBe('challenge-pending');
  });

  it('omits encoded default Standard rules from offers for a T1 receiver', () => {
    const w = setup();
    const rules = encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 });
    expect(rules).not.toBeNull();
    w.action('a', { t: 'challenge-send', publicId: 'b'.repeat(22), rules: rules! });
    expect(w.offer()).not.toHaveProperty('rules');
    w.action('b', { t: 'challenge-answer', id: w.offer().id, accept: true });
    expect(w.messages('a').at(-1)?.t).toBe('challenge-accepted');
  });

  it('preserves Turbo, best-of-three, best-of-five and Custom offers verbatim', () => {
    for (const choice of [
      { custom: CUSTOM_DEFAULT, turbo: true, setsMode: 1 },
      { custom: CUSTOM_DEFAULT, turbo: false, setsMode: 3 },
      { custom: CUSTOM_DEFAULT, turbo: false, setsMode: 5 },
      { custom: { ...CUSTOM_DEFAULT, on: true }, turbo: false, setsMode: 1 },
      { custom: { ...CUSTOM_DEFAULT, speed: 1.5 }, turbo: false, setsMode: 1 },
    ]) {
      const w = setup();
      const rules = encodeChallengeRules(choice);
      expect(rules).not.toBeNull();
      w.action('a', { t: 'challenge-send', publicId: 'b'.repeat(22), rules: rules! });
      expect(w.offer().rules).toBe(rules);
    }
  });

  it('forwards exactly the validated chosen code and keeps accepted messages unchanged', () => {
    const w = setup();
    const rules = '1121102000200000000';
    const msg: ChallengeClientMsg = { t: 'challenge-send', publicId: 'b'.repeat(22), rules };
    const check = w.presence.prepareChallenge('a', w.tabs.a!, msg);
    expect(check).not.toBeNull();
    msg.rules = 'invalid';
    check!.complete(true);
    expect(w.offer().rules).toBe(rules);
    w.action('b', { t: 'challenge-answer', id: w.offer().id, accept: true });
    const accepted = w.messages('a').find(m => m.t === 'challenge-accepted');
    expect(accepted).toMatchObject({ t: 'challenge-accepted', id: w.offer().id, role: 'host' });
    expect(accepted).not.toHaveProperty('rules');
  });

  it('refuses invalid rules before preparing an authoritative read even through a typed bypass', () => {
    for (const rules of ['custom', '', '2' + '0'.repeat(18), '1' + 'z'.repeat(18), {}, null, 3]) {
      const w = setup();
      const msg = { t: 'challenge-send', publicId: 'b'.repeat(22), rules } as unknown as ChallengeClientMsg;
      expect(w.presence.prepareChallenge('a', w.tabs.a!, msg)).toBeNull();
      expect(w.messages('a')).toEqual([{ t: 'challenge-error', reason: 'unavailable' }]);
      expect(w.messages('b')).toEqual([]);
    }
  });

  it('accept sends the same unranked room with distinct private role seats only to participating tabs', () => {
    const w = setup();
    w.add('a', 'a2'); w.add('b', 'b2');
    w.send();
    const offer = w.offer();
    expect(offer).toMatchObject({ publicId: 'aaaaaaaaaaaaaaaaaaaaaa', expiresAt: 20_000, serverTime: 0 });
    w.action('b', { t: 'challenge-answer', id: offer.id, accept: true }, 'b2');
    const host = w.messages('a').find(m => m.t === 'challenge-accepted');
    const guest = w.messages('b2').find(m => m.t === 'challenge-accepted');
    if (host?.t !== 'challenge-accepted' || guest?.t !== 'challenge-accepted') throw new Error('not accepted');
    expect(host.code).toBe(guest.code);
    expect([host.role, guest.role]).toEqual(['host', 'guest']);
    expect(host.seat).not.toBe(guest.seat);
    expect(w.messages('a2')).toEqual([]);
    expect(w.messages('b').at(-1)).toEqual({ t: 'challenge-ended', id: offer.id, reason: 'cancelled' });
    expect(w.rooms.join(host.code, member(), host.seat)).toMatchObject({ role: 'host', peer: false });
    expect(w.rooms.join(guest.code, member(), guest.seat)).toMatchObject({ role: 'guest', peer: true });
    w.action('b', { t: 'challenge-answer', id: offer.id, accept: true });
    expect(w.rooms.size).toBe(1);
    expect(w.messages('b').filter(m => m.t === 'challenge-accepted')).toHaveLength(0);
  });
  it('is pending at 19999ms and expires exactly at 20000ms, once despite a late accepted read', () => {
    const w = setup(); w.send();
    const id = w.offer().id;
    const checking = w.presence.prepareChallenge('b', w.tabs.b!, { t: 'challenge-answer', id, accept: true });
    expect(checking?.accounts).toEqual(['b', 'a']);
    w.at(19_999); w.presence.sweep();
    expect(w.messages('a').filter(m => m.t === 'challenge-ended')).toHaveLength(0);
    w.at(20_000); w.presence.sweep();
    checking!.complete(true);
    w.action('a', { t: 'challenge-cancel', id });
    w.presence.sweep();
    expect(w.messages('a').filter(m => m.t === 'challenge-ended')).toEqual([{ t: 'challenge-ended', id, reason: 'no-answer' }]);
    expect(w.messages('b').filter(m => m.t === 'challenge-ended')).toHaveLength(1);
    expect(w.rooms.size).toBe(0);
  });

  it('accepts at 19999ms and holds both participants unavailable until joining a match', () => {
    const w = setup(); w.send(); const id = w.offer().id;
    w.at(19_999); w.action('b', { t: 'challenge-answer', id, accept: true });
    expect(w.messages('a').at(-1)?.t).toBe('challenge-accepted');
    w.send('c', 'b');
    expect(w.messages('c').at(-1)).toEqual({ t: 'challenge-error', reason: 'busy' });
    w.action('b', { t: 'challenge-answer', id, accept: true });
    expect(w.messages('b').filter(m => m.t === 'challenge-accepted')).toHaveLength(1);
    expect(w.rooms.size).toBe(1);
  });

  it('admits five sends per account across tabs, refuses the sixth and resets at 60000ms', () => {
    const w = setup(); w.add('a', 'a2');
    for (let i = 0; i < 5; i++) {
      w.send('a', 'b', i % 2 ? 'a2' : 'a');
      const p = [...w.messages(i % 2 ? 'a2' : 'a')].reverse().find(m => m.t === 'challenge-pending');
      if (p?.t !== 'challenge-pending') throw new Error('send refused');
      w.action('a', { t: 'challenge-cancel', id: p.id }, i % 2 ? 'a2' : 'a');
    }
    expect(w.messages('b').filter(m => m.t === 'challenge-offer')).toHaveLength(5);
    w.send('a', 'b', 'a2');
    expect(w.messages('a2').at(-1)).toEqual({ t: 'challenge-error', reason: 'rate-limited' });
    w.at(60_000); w.send();
    expect(w.messages('a').at(-1)?.t).toBe('challenge-pending');
    expect(w.messages('b').filter(m => m.t === 'challenge-offer')).toHaveLength(6);
  });

  it('counts refused sends in a rolling window rather than resetting at the first attempt boundary', () => {
    const w = setup(); w.presence.setFriends('a', []);
    for (let i = 0; i < 5; i++) w.send();
    expect(w.messages('a')).toEqual(Array.from({ length: 5 }, () => ({ t: 'challenge-error', reason: 'unavailable' })));
    w.at(59_999);
    for (let i = 0; i < 5; i++) w.send();
    w.at(60_000); w.send();
    expect(w.messages('a').at(-1)).toEqual({ t: 'challenge-error', reason: 'rate-limited' });
    w.at(120_000); w.send();
    expect(w.messages('a').at(-1)).toEqual({ t: 'challenge-error', reason: 'unavailable' });
  });

  it('keeps at most one unordered pair under repeated and crossed sends', () => {
    const w = setup(); w.send();
    for (let i = 0; i < 4; i++) { w.send(); w.send('b', 'a'); }
    expect(w.messages('a').filter(m => m.t === 'challenge-pending')).toHaveLength(1);
    expect(w.messages('b').filter(m => m.t === 'challenge-offer')).toHaveLength(1);
    expect(w.messages('a').filter(m => m.t === 'challenge-offer')).toHaveLength(0);
    expect(w.messages('b').filter(m => m.t === 'challenge-error')).toEqual(Array.from({ length: 4 }, () => ({ t: 'challenge-error', reason: 'pending' })));
  });

  it('refuses another friend as busy while prompting or waiting without charging the receiver', () => {
    const w = setup(); w.send();
    w.send('a', 'c');
    expect(w.messages('a').at(-1)).toEqual({ t: 'challenge-error', reason: 'busy' });
    for (let i = 0; i < 5; i++) w.send('c', i % 2 ? 'a' : 'b');
    expect(w.messages('c')).toEqual(Array.from({ length: 5 }, () => ({ t: 'challenge-error', reason: 'busy' })));
    w.send('c', 'b');
    expect(w.messages('c').at(-1)).toEqual({ t: 'challenge-error', reason: 'rate-limited' });
    w.action('b', { t: 'challenge-answer', id: w.offer().id, accept: false });
    for (let i = 0; i < 5; i++) {
      w.send('b', 'a');
      const p = [...w.messages('b')].reverse().find(m => m.t === 'challenge-pending');
      if (p?.t !== 'challenge-pending') throw new Error('receiver budget spent by incoming offers');
      w.action('b', { t: 'challenge-cancel', id: p.id });
    }
    expect(w.messages('b').filter(m => m.t === 'challenge-pending')).toHaveLength(5);
  });

  it.each(['declined', 'cancelled', 'offline', 'busy', 'hidden', 'unfriend', 'drop'] as const)('settles %s once, including a late accepted read', outcome => {
    const w = setup(); w.send(); const id = w.offer().id;
    const checking = outcome === 'declined' ? null : w.presence.prepareChallenge('b', w.tabs.b!, { t: 'challenge-answer', id, accept: true });
    if (outcome === 'declined') w.action('b', { t: 'challenge-answer', id, accept: false });
    if (outcome === 'cancelled') w.action('a', { t: 'challenge-cancel', id });
    if (outcome === 'offline') w.presence.disconnect('b', w.tabs.b!);
    if (outcome === 'busy') w.presence.report('b', w.tabs.b!, 'match');
    if (outcome === 'hidden') w.presence.setShowStatus('b', false);
    if (outcome === 'unfriend') w.presence.setFriends('a', []);
    if (outcome === 'drop') w.presence.drop('b');
    checking?.complete(true); checking?.complete(true);
    w.action('b', { t: 'challenge-answer', id, accept: true });
    const reason = outcome === 'hidden' || outcome === 'unfriend' ? 'unavailable' : outcome === 'drop' ? 'offline' : outcome;
    expect(w.messages('a').filter(m => m.t === 'challenge-ended')).toEqual([{ t: 'challenge-ended', id, reason }]);
    expect(w.rooms.size).toBe(0);
  });

  it('rejects nonfriends, hidden, match and grace-only peers, and checks both players', () => {
    for (const kind of ['nonfriend', 'hidden', 'match', 'grace', 'sender-hidden', 'sender-match']) {
      const w = setup();
      if (kind === 'nonfriend') w.presence.setFriends('a', []);
      if (kind === 'hidden') w.presence.setShowStatus('b', false);
      if (kind === 'match') w.presence.report('b', w.tabs.b!, 'match');
      if (kind === 'grace') w.presence.disconnect('b', w.tabs.b!);
      if (kind === 'sender-hidden') w.presence.setShowStatus('a', false);
      if (kind === 'sender-match') w.presence.report('a', w.tabs.a!, 'match');
      w.send();
      expect(w.messages('a').at(-1), kind).toEqual({ t: 'challenge-error', reason: 'unavailable' });
      expect(w.messages('b').filter(m => m.t === 'challenge-offer'), kind).toHaveLength(0);
    }
  });

  it('only the initiating socket can cancel and only a socket offered the challenge can answer', () => {
    const w = setup(); w.add('a', 'a2'); w.send(); const id = w.offer().id;
    w.add('b', 'b-late');
    w.action('a', { t: 'challenge-cancel', id }, 'a2');
    w.action('b', { t: 'challenge-answer', id, accept: true }, 'b-late');
    w.action('c', { t: 'challenge-answer', id, accept: true });
    expect(w.rooms.size).toBe(0);
    expect(w.messages('a').at(-1)?.t).toBe('challenge-pending');
    w.action('b', { t: 'challenge-answer', id, accept: false });
    expect(w.messages('a').at(-1)).toEqual({ t: 'challenge-ended', id, reason: 'declined' });
  });

  it('does not publish an in-flight send after its originating socket disconnects or authoritative refusal', () => {
    const w = setup(); w.add('a', 'a2');
    const checking = w.presence.prepareChallenge('a', w.tabs.a!, { t: 'challenge-send', publicId: 'bbbbbbbbbbbbbbbbbbbbbb' });
    w.presence.disconnect('a', w.tabs.a!); checking!.complete(true);
    expect(w.messages('b')).toEqual([]);
    const other = setup();
    const refused = other.presence.prepareChallenge('a', other.tabs.a!, { t: 'challenge-send', publicId: 'bbbbbbbbbbbbbbbbbbbbbb' });
    refused!.complete(false);
    expect(other.messages('a')).toEqual([{ t: 'challenge-error', reason: 'unavailable' }]);
    expect(other.messages('b')).toEqual([]);
  });

  it('the first answering socket claims acceptance before asynchronous validation completes', () => {
    const w = setup(); w.add('b', 'b2'); w.send(); const id = w.offer().id;
    const first = w.presence.prepareChallenge('b', w.tabs.b!, { t: 'challenge-answer', id, accept: true });
    const second = w.presence.prepareChallenge('b', w.tabs.b2!, { t: 'challenge-answer', id, accept: true });
    expect(first).not.toBeNull(); expect(second).toBeNull();
    w.action('b', { t: 'challenge-answer', id, accept: false }, 'b2');
    first!.complete(true);
    expect(w.messages('b').filter(m => m.t === 'challenge-accepted')).toHaveLength(1);
    expect(w.messages('b2').filter(m => m.t === 'challenge-accepted')).toHaveLength(0);
    expect(w.messages('b2').at(-1)).toEqual({ t: 'challenge-ended', id, reason: 'cancelled' });
    expect(w.rooms.size).toBe(1);
  });

  it('refuses busy sends before any asynchronous validation can queue them', () => {
    const w = setup(); w.send(); const id = w.offer().id;
    const queued = w.presence.prepareChallenge('c', w.tabs.c!, { t: 'challenge-send', publicId: 'bbbbbbbbbbbbbbbbbbbbbb' });
    expect(queued).toBeNull();
    expect(w.messages('c')).toEqual([{ t: 'challenge-error', reason: 'busy' }]);
    w.action('a', { t: 'challenge-cancel', id });
    expect(w.messages('b').filter(m => m.t === 'challenge-offer')).toHaveLength(1);
  });

});

describe('3248 a room that both entered and one left', () => {
  const met = () => {
    const w = setup(); w.send();
    w.action('b', { t: 'challenge-answer', id: w.offer().id, accept: true });
    const accepted = (key: string) => w.messages(key).find(m => m.t === 'challenge-accepted') as Extract<ChallengeServerMsg, { t: 'challenge-accepted' }>;
    const host = member(), guest = member();
    w.rooms.join(accepted('a').code, host, accepted('a').seat);
    w.rooms.join(accepted('b').code, guest, accepted('b').seat);
    return { w, host, guest };
  };

  it('keeps both occupied while they sit in it', () => {
    const { w } = met();
    w.send('c', 'a');
    expect(w.messages('c').at(-1)).toEqual({ t: 'challenge-error', reason: 'busy' });
    w.send();
    expect(w.messages('a').at(-1)).toEqual({ t: 'challenge-error', reason: 'unavailable' });
  });

  it.each(['host', 'guest'] as const)('frees both as soon as the %s leaves', who => {
    const t = met();
    t.w.rooms.leave(t[who]);
    t.w.send();
    expect(t.w.messages('a').at(-1)?.t).toBe('challenge-pending');
  });
});

describe('3248 invitations to two against two', () => {
  const RULES = '3201';
  /** A tab of `b` whose hello said it reads such an offer. */
  const current = (w: ReturnType<typeof setup>, key = 'b-new') => {
    const got: PresenceServerMsg[] = [];
    const tab = { got, team: true, send: (msg: PresenceServerMsg) => { got.push(msg); } };
    w.tabs[key] = tab;
    w.presence.connect({ accountId: 'b', publicId: 'b'.repeat(22), showStatus: true, friends: ['a', 'c'] }, tab);
    return tab;
  };
  const send = (w: ReturnType<typeof setup>) => w.action('a', { t: 'challenge-send', publicId: 'b'.repeat(22), rules: RULES });

  it('offers it to the tabs that read it and to no older one', () => {
    const w = setup(); current(w); send(w);
    expect(w.offer('b-new').rules).toBe(RULES);
    expect(w.messages('b')).toEqual([]);
    w.action('b', { t: 'challenge-answer', id: w.offer('b-new').id, accept: true });
    expect(w.messages('a').map(m => m.t)).toEqual(['challenge-pending']);
    w.action('b', { t: 'challenge-answer', id: w.offer('b-new').id, accept: true }, 'b-new');
    expect(w.messages('a').at(-1)?.t).toBe('challenge-accepted');
    expect(w.messages('b')).toEqual([]);
  });

  it('answers the sender at once when the friend has only an older game open', () => {
    const w = setup(); send(w);
    expect(w.messages('a')).toEqual([{ t: 'challenge-error', reason: 'unavailable' }]);
    expect(w.messages('b')).toEqual([]);
    w.send();
    expect(w.messages('a').at(-1)?.t).toBe('challenge-pending');
  });

  it('offers a waiting invitation to a tab that arrives only when that tab reads it', () => {
    const w = setup();
    w.presence.disconnect('b', w.tabs.b!);
    let messages = 0;
    w.presence.prepareChallenge('a', w.tabs.a!, { t: 'challenge-send', publicId: 'b'.repeat(22), rules: RULES }, { account: 'b', send: () => { messages++; } })!.complete(true);
    expect(messages).toBe(1);
    const old = w.add('b', 'b-old', ['a', 'c']);
    expect(old.got.filter(m => m.t === 'challenge-offer')).toEqual([]);
    current(w);
    expect(w.offer('b-new').rules).toBe(RULES);
  });
});
