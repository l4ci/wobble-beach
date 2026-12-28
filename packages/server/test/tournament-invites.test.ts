import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, PRESENCE_MAX_BYTES, encodeChallengeRules, parsePresenceClientMsg, parsePresenceServerMsg, type PresenceServerMsg, type TourClientMsg, type TourInviteClientMsg, type TourServerMsg } from '@wobble/shared';
import { createPresence, PRESENCE_GRACE_MS, type PresenceConnection } from '../src/presence';
import { TOUR_INVITE_PAUSE_MS, TOUR_INVITES_PER_MINUTE } from '../src/tournament-invites';
import { createTournamentRooms, LOBBY_IDLE_MS, type TourConn } from '../src/tournament-rooms';

// Friends invited to a tournament room (#2892): who may ask, whom, and what the host hears.
const RULES = encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 })!;
const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } });
const pub = (id: string): string => id.repeat(22);
type Tab = PresenceConnection & { got: PresenceServerMsg[] };
type Page = TourConn & { got: TourServerMsg[] };

/** `a` hosts; `a`, `b` and `c` are friends; `s` is a stranger. */
function setup() {
  let time = 1_000;
  const friends: Record<string, string[]> = { a: ['b', 'c'], b: ['a', 'c'], c: ['a', 'b'], s: [] }, hidden = new Set<string>();
  const tours = createTournamentRooms({ now: () => time, randomInt: () => 0, verify: async () => null, reserve: () => ({ code: 'CODE', hostSeat: 'h'.repeat(20), guestSeat: 'g'.repeat(20) }) });
  const presence = createPresence({ now: () => time, tours });
  const add = (id: string): Tab => {
    const got: PresenceServerMsg[] = [], tab: Tab = { got, send: m => { got.push(m); } };
    presence.connect({ accountId: id, publicId: pub(id), showStatus: !hidden.has(id), friends: friends[id]! }, tab);
    return tab;
  };
  const tabs: Record<string, Tab> = { a: add('a'), b: add('b'), c: add('c'), s: add('s') };
  const page = (): Page => { const got: TourServerMsg[] = []; return { got, send: m => { got.push(m); }, close() {} }; };
  const create = (id: string, places: 4 | 8 = 4) => { const p = page(); tours.create(p, { account: id, device: null, address: id }, look(id), { places, rules: RULES }); return p; };
  const join = (id: string, room: string) => { const p = page(); tours.join(p, { account: id, device: null, address: id }, look(id), room); return p; };
  const say = (p: Page, m: TourClientMsg): void => { tours.receive(p, m); };
  const host = create('a'), joined = host.got.find(m => m.t === 'joined')!, room = joined.t === 'joined' ? joined.token : '', code = joined.t === 'joined' ? joined.code : '';
  /** What the route does: prepare, read the store, complete. */
  const act = (from: string, msg: TourInviteClientMsg, tab = tabs[from]!): void => {
    const check = presence.prepareTourInvite(from, tab, msg), of = Object.keys(friends).find(id => pub(id) === msg.publicId);
    check?.complete(!!of && friends[from]!.includes(of), !!check.friend && !hidden.has(check.friend));
  };
  const invite = (to = 'b', from = 'a', token = room): void => { act(from, { t: 'tour-invite', publicId: pub(to), room: token }); };
  const decline = (from = 'b', to = 'a'): void => { act(from, { t: 'tour-decline', publicId: pub(to) }); };
  const reasons = (id = 'a') => tabs[id]!.got.flatMap(m => (m.t === 'tour-invite-error' ? [m.reason] : []));
  const offers = (tab: Tab | string) => (typeof tab === 'string' ? tabs[tab]! : tab).got.filter(m => m.t === 'tour-offer');
  return { presence, tours, tabs, add, create, join, say, host, room, code, act, invite, decline, reasons, offers, friends,
    hide: (id: string) => { hidden.add(id); presence.setShowStatus(id, false); }, gone: (id: string) => { presence.disconnect(id, tabs[id]!); },
    pass: (ms: number) => { time += ms; presence.sweep(); }, at: () => time };
}

describe('an invitation', () => {
  it('reaches every socket of the friend with the room, and names the host by the public id only', () => {
    const w = setup(), second = w.add('b');
    w.join('c', w.room); w.invite();
    const offer = { t: 'tour-offer', publicId: pub('a'), room: w.room, places: 4, taken: 2, rules: RULES };
    expect(w.offers('b')).toEqual([offer]); expect(w.offers(second)).toEqual([offer]);
    expect(w.reasons()).toEqual([]);
    expect([w.offers('a'), w.offers('c'), w.offers('s')]).toEqual([[], [], []]);
  });
  it('to a public room names no field an older friend refuses', () => {
    const w = setup();
    w.say(w.host, { t: 'settings', places: 4, rules: RULES, open: true }); w.invite();
    expect(w.offers('b')).toStrictEqual([{ t: 'tour-offer', publicId: pub('a'), room: w.room, places: 4, taken: 1, rules: RULES }]);
  });
  it('is unavailable for a stranger, an unknown id and the host itself', () => {
    const w = setup();
    w.invite('s'); w.invite('x'); w.invite('a');
    expect(w.reasons()).toEqual(['unavailable', 'unavailable', 'unavailable']);
    expect(w.offers('s')).toEqual([]);
    expect(w.tabs.a!.got.filter(m => m.t === 'tour-invite-error').map(m => m.publicId)).toEqual([pub('s'), pub('x'), pub('a')]);
  });
  it('is unavailable for anybody but the host, and without the token of the own room', () => {
    const w = setup();
    w.join('c', w.room);
    w.invite('b', 'c'); expect(w.reasons('c')).toEqual(['unavailable']);
    w.invite('b', 'a', 'x'.repeat(22)); w.invite('b', 'a', w.code);
    expect(w.reasons()).toEqual(['unavailable', 'unavailable']);
    expect(w.offers('b')).toEqual([]);
  });
  it('the new host may invite and the one who left may not', () => {
    const w = setup();
    w.join('c', w.room); w.say(w.host, { t: 'leave' });
    w.invite('b', 'a'); w.invite('b', 'c');
    expect(w.reasons('a')).toEqual(['unavailable']); expect(w.reasons('c')).toEqual([]);
    expect(w.offers('b')).toMatchObject([{ publicId: pub('c'), taken: 1 }]);
  });
  it('a removed player may not invite, and the host may ask that player again', () => {
    const w = setup(), page = w.join('c', w.room), at = page.got.find(m => m.t === 'joined');
    w.say(w.host, { t: 'kick', id: at?.t === 'joined' ? at.you : -1 });
    w.invite('b', 'c'); expect(w.reasons('c')).toEqual(['unavailable']);
    w.invite('c'); expect(w.offers('c')).toMatchObject([{ taken: 1 }]);
  });
  it('is unavailable for a full, a started and a closed room', () => {
    const w = setup();
    for (const id of ['c', 'x', 'y']) w.join(id, w.room);
    w.invite(); expect(w.reasons()).toEqual(['unavailable']);
    w.say(w.host, { t: 'start' });
    w.invite(); expect(w.reasons()).toEqual(['unavailable', 'unavailable']);
    const other = setup(); other.pass(LOBBY_IDLE_MS); other.tours.sweep();
    other.invite(); expect(other.reasons()).toEqual(['unavailable']);
    expect([...w.offers('b'), ...other.offers('b')]).toEqual([]);
  });
  it('a room that starts while the store is read takes no invitation', () => {
    const w = setup(), check = w.presence.prepareTourInvite('a', w.tabs.a!, { t: 'tour-invite', publicId: pub('b'), room: w.room })!;
    for (const id of ['c', 'x']) w.join(id, w.room);
    w.say(w.host, { t: 'start' }); check.complete(true, true); check.complete(true, true);
    expect(w.reasons()).toEqual(['unavailable']); expect(w.offers('b')).toEqual([]);
  });
  it('a hidden friend reads exactly as an absent one, also in a match, in the grace time and during a pause', () => {
    const answer = (prepare: (w: ReturnType<typeof setup>) => void) => { const w = setup(); prepare(w); w.tabs.a!.got.length = 0; w.invite(); expect(w.offers('b')).toEqual([]); return w.tabs.a!.got; };
    const absent = [{ t: 'tour-invite-error', publicId: pub('b'), reason: 'offline' }];
    expect(answer(w => { w.gone('b'); w.pass(PRESENCE_GRACE_MS); })).toEqual(absent);
    expect(answer(w => { w.gone('b'); })).toEqual(absent);
    expect(answer(w => { w.hide('b'); })).toEqual(absent);
    expect(answer(w => { w.presence.report('b', w.tabs.b!, 'match'); w.hide('b'); })).toEqual(absent);
    expect(answer(w => { w.decline(); w.hide('b'); })).toEqual(absent);
  });
  it('the store decides about the status before the registry hears of it', () => {
    const w = setup();
    w.presence.prepareTourInvite('a', w.tabs.a!, { t: 'tour-invite', publicId: pub('b'), room: w.room })!.complete(true, false);
    expect(w.reasons()).toEqual(['offline']);
  });
  it('a friend in a match is busy', () => {
    const w = setup(); w.presence.report('b', w.tabs.b!, 'match');
    w.invite(); expect(w.reasons()).toEqual(['busy']);
    w.presence.report('b', w.tabs.b!, 'online');
    w.invite(); expect(w.offers('b')).toHaveLength(1);
  });
  it('more than five in a minute are refused, and refused ones count', () => {
    const w = setup();
    for (let i = 0; i < TOUR_INVITES_PER_MINUTE - 1; i++) w.invite('s');
    w.invite(); expect(w.offers('b')).toHaveLength(1);
    w.invite(); expect(w.reasons().at(-1)).toBe('rate-limited');
    w.pass(59_999); w.invite(); expect(w.reasons().at(-1)).toBe('rate-limited');
    w.pass(60_000); w.invite(); expect(w.offers('b')).toHaveLength(2);
  });
  it('a socket that closed meanwhile starts nothing', () => {
    const w = setup(), check = w.presence.prepareTourInvite('a', w.tabs.a!, { t: 'tour-invite', publicId: pub('b'), room: w.room })!;
    w.gone('a'); check.complete(true, true);
    expect(w.offers('b')).toEqual([]);
    expect(w.presence.prepareTourInvite('a', w.tabs.a!, { t: 'tour-invite', publicId: pub('b'), room: w.room })).toBeNull();
  });
});

describe('a friend with a place in a tournament', () => {
  it('reads as busy in a tournament that runs, also before its next match, until it gives up', () => {
    const w = setup(), own = w.create('b'), joined = own.got.find(m => m.t === 'joined')!, token = joined.t === 'joined' ? joined.token : '';
    w.join('c', token); w.join('s', token); w.say(own, { t: 'start' });
    expect(own.got.some(m => m.t === 'bracket')).toBe(true);
    w.invite(); expect(w.offers('b')).toEqual([]); expect(w.reasons()).toEqual(['busy']);
    w.say(own, { t: 'leave' }); w.invite(); expect(w.offers('b')).toHaveLength(1);
  });
  it('reads as busy in a waiting room, its own or this one, and is free again without the place', () => {
    const w = setup(), own = w.create('b');
    w.invite(); expect(w.offers('b')).toEqual([]); expect(w.reasons()).toEqual(['busy']);
    w.say(own, { t: 'leave' }); w.invite(); expect(w.offers('b')).toHaveLength(1);
    w.join('b', w.room); w.invite(); expect(w.reasons()).toEqual(['busy', 'busy']);
  });
  it('still reads as offline while hidden', () => {
    const w = setup(); w.create('b'); w.hide('b');
    w.invite(); expect(w.reasons()).toEqual(['offline']);
  });
});

describe('a "no"', () => {
  it('pauses this host for this friend for two minutes, and the host is not told', () => {
    const w = setup(); w.invite();
    const heard = w.tabs.a!.got.length;
    w.decline(); expect(w.tabs.a!.got).toHaveLength(heard);
    w.invite(); expect(w.reasons()).toEqual(['busy']);
    w.invite('c'); expect(w.offers('c')).toHaveLength(1);
    w.pass(TOUR_INVITE_PAUSE_MS - 1); w.invite(); expect(w.reasons()).toEqual(['busy', 'busy']);
    w.pass(1); w.invite(); expect(w.offers('b')).toHaveLength(2);
  });
  it('holds only in this direction, and also when the host reconnects', () => {
    const w = setup(); w.invite(); w.decline(); w.say(w.host, { t: 'leave' });
    const tokenOf = (p: ReturnType<typeof w.create>): string => { const m = p.got.find(x => x.t === 'joined'); return m?.t === 'joined' ? m.token : ''; };
    const own = w.create('b'); w.invite('a', 'b', tokenOf(own)); expect(w.offers('a')).toHaveLength(1);
    w.say(own, { t: 'leave' });
    w.gone('a'); w.pass(PRESENCE_GRACE_MS); w.tabs.a = w.add('a');
    w.invite('b', 'a', tokenOf(w.create('a'))); expect(w.reasons()).toEqual(['busy']);
  });
  it('counts for a host whose page is hidden at that moment', () => {
    const w = setup(); w.invite();
    w.gone('a'); w.pass(PRESENCE_GRACE_MS); w.pass(30_000);
    w.decline(); w.tabs.a = w.add('a');
    w.invite(); expect(w.reasons()).toEqual(['busy']);
  });
  it('counts only from a friend of the host', () => {
    const w = setup();
    w.presence.setFriends('b', ['c']);
    w.decline(); w.presence.setFriends('b', ['a', 'c']);
    w.invite(); expect(w.offers('b')).toHaveLength(1);
    w.decline('b', 'b'); w.decline('b', 'x');
    expect(w.tabs.b!.got.filter(m => m.t === 'tour-invite-error')).toEqual([]);
  });
});

describe('what the server keeps', () => {
  it('nothing at the start, and nothing once everything has expired', () => {
    const w = setup(); expect(w.presence.tourInvitesHeld()).toBe(0);
    w.invite(); w.decline(); expect(w.presence.tourInvitesHeld()).toBe(2);
    w.pass(60_000); expect(w.presence.tourInvitesHeld()).toBe(1);
    w.pass(TOUR_INVITE_PAUSE_MS); expect(w.presence.tourInvitesHeld()).toBe(0);
  });
  it('a deleted account leaves neither send times nor pauses, as host and as friend', () => {
    for (const id of ['a', 'b']) {
      const w = setup(); w.invite(); w.decline();
      w.presence.drop(id);
      expect(w.presence.tourInvitesHeld(), id).toBe(id === 'a' ? 0 : 1);
    }
    const w = setup(); w.invite(); w.decline(); w.gone('a'); w.pass(PRESENCE_GRACE_MS);
    w.presence.drop('a'); expect(w.presence.tourInvitesHeld()).toBe(0);
  });
  it('a deletion while the store is read keeps nothing either', () => {
    const w = setup();
    const check = w.presence.prepareTourInvite('a', w.tabs.a!, { t: 'tour-invite', publicId: pub('b'), room: w.room })!;
    w.presence.drop('a'); check.complete(true, true);
    expect(w.presence.tourInvitesHeld()).toBe(0); expect(w.offers('b')).toEqual([]);
  });
  it('a "no" is settled in memory, without a question to the store', () => {
    const w = setup(); w.invite();
    expect(w.presence.prepareTourInvite('b', w.tabs.b!, { t: 'tour-decline', publicId: pub('a') })).toBeNull();
    w.invite(); expect(w.reasons()).toEqual(['busy']);
  });
});

describe('the messages', () => {
  const room = 'r'.repeat(22), publicId = pub('b');
  it('pass the parser of their side in the size a presence message may have', () => {
    const rules = encodeChallengeRules({ custom: { ...CUSTOM_DEFAULT, on: true }, turbo: false, setsMode: 1 })!;
    for (const m of [{ t: 'tour-invites' }, { t: 'tour-offer', publicId, room, places: 16, taken: 15, rules }, { t: 'tour-invite-error', publicId, reason: 'rate-limited' }]) {
      expect(JSON.stringify(m).length).toBeLessThan(PRESENCE_MAX_BYTES);
      expect(parsePresenceServerMsg(JSON.stringify(m))).toEqual(m);
    }
    for (const m of [{ t: 'tour-invite', publicId, room }, { t: 'tour-decline', publicId }]) expect(parsePresenceClientMsg(JSON.stringify(m))).toEqual(m);
  });
  it('fail with a wrong field, a room code or something extra', () => {
    for (const m of [{ t: 'tour-invite', publicId }, { t: 'tour-invite', publicId, room: 'ABCDEF' }, { t: 'tour-invite', publicId: 'b', room }, { t: 'tour-invite', publicId, room, note: 'hi' }, { t: 'tour-decline' }, { t: 'tour-decline', publicId, room }, { t: 'tour-invites' }])
      expect(parsePresenceClientMsg(JSON.stringify(m)), JSON.stringify(m)).toBeNull();
    for (const m of [{ t: 'tour-offer', publicId, room, places: 5, taken: 1, rules: RULES }, { t: 'tour-offer', publicId, room, places: 4, taken: 0, rules: RULES }, { t: 'tour-offer', publicId, room, places: 4, taken: 1, rules: 'x' }, { t: 'tour-invite-error', publicId, reason: 'declined' }])
      expect(parsePresenceServerMsg(JSON.stringify(m)), JSON.stringify(m)).toBeNull();
  });
  it('a client that does not know a message drops it: the parser answers null for a type it has no check for', () => {
    expect(parsePresenceServerMsg(JSON.stringify({ t: 'tour-of-a-later-version', publicId, room }))).toBeNull();
  });
});
