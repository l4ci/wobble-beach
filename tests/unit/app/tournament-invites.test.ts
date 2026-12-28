import { describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT, encodeChallengeRules, type FriendRow, type TourInviteClientMsg, type TourInviteServerMsg } from '@wobble/shared/protocol';
import { createTournamentInvites, TOUR_OFFER_LEAST_MS, TOUR_OFFER_MS } from '../../../src/app/tournament-invites';
import type { FriendsView } from '../../../src/ui/contracts/friends';
import type { CupPlayer, CupView } from '../../../src/ui/contracts/online-tournament';

// Friends invited to a tournament room (#2892), on the device of the host and of the friend.
const ADA = 'AdaPublicId00000000002', BO = 'BoPublicId000000000004', CY = 'CyPublicId000000000005';
const ROOM = 'RoomToken0000000000001', OTHER = 'RoomToken0000000000002';
const RULES = { custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 as const }, CODE = encodeChallengeRules(RULES)!;
const row = (publicId: string, name: string): FriendRow => ({ publicId, name, country: 'DE', level: 2, look: null, score: { won: 0, lost: 0 } });
const player = (id: number, over: Partial<CupPlayer> = {}): CupPlayer => ({ id, look: { name: `P${id}`, country: 'DE', color: 'Rot', ball: 'classic', skin: { id: 'round', parts: [] } }, guest: false, on: true, host: false, me: false, ...over });

function rig() {
  const flags = { signedIn: true, visible: true, inMatch: false, blocked: false, online: true, menu: true, layers: 0, now: 1_000 };
  let friends: FriendsView = { status: 'ready', pending: [], reply: { friends: [row(ADA, 'Ada'), row(BO, 'Bo'), row(CY, 'Cy')], incoming: [], outgoing: [], allowRequests: true, showStatus: true }, presence: { [ADA]: 'online', [BO]: 'match' } };
  let cup: Pick<CupView, 'phase' | 'token' | 'players' | 'settings'> = { phase: 'new', token: null, players: [], settings: { places: 4, rules: RULES } };
  const sent: TourInviteClientMsg[] = [], changed = vi.fn(), join = vi.fn(), poll = vi.fn();
  const svc = createTournamentInvites({
    friends: () => friends, poll, signedIn: () => flags.signedIn, visible: () => flags.visible, inMatch: () => flags.inMatch, blocked: () => flags.blocked, now: () => flags.now, menuOpen: () => flags.menu, layers: () => flags.layers,
    cup: () => cup, send: m => { if (flags.online) sent.push(m); return flags.online; }, join, changed,
  });
  const host = (token = ROOM): void => { cup = { ...cup, phase: 'room', token, players: [player(1, { host: true, me: true }), player(2)] }; };
  const offer = (publicId = ADA, room = ROOM, over: object = {}): void => { svc.receive({ t: 'tour-offer', publicId, room, places: 8, taken: 3, rules: CODE, ...over } as TourInviteServerMsg); };
  const fail = (reason: 'offline' | 'busy' | 'rate-limited' | 'unavailable', publicId = ADA): void => { svc.receive({ t: 'tour-invite-error', publicId, reason }); };
  return { svc, sent, changed, join, poll, flags, host, offer, fail, ready: () => { svc.receive({ t: 'tour-invites' }); },
    cup: (next: Partial<typeof cup>) => { cup = { ...cup, ...next }; }, see: (next: Partial<FriendsView>) => { friends = { ...friends, ...next }; } };
}
const invited = (r: ReturnType<typeof rig>) => r.svc.friends().filter(f => f.invited).map(f => f.publicId);

describe('the host', () => {
  it('invites nobody before the server says that it knows invitations, nor after the connection ended', () => {
    const r = rig(); r.host();
    expect(r.svc.canInvite()).toBe(false); r.svc.invite(ADA); expect(r.sent).toEqual([]);
    r.ready(); expect(r.svc.canInvite()).toBe(true);
    r.svc.connected(true); expect(r.svc.canInvite()).toBe(true);
    r.svc.connected(false); expect(r.svc.canInvite()).toBe(false); r.svc.invite(ADA); expect(r.sent).toEqual([]);
  });
  it('invites only as signed-in host of an open room with a free place', () => {
    const r = rig(); r.host(); r.ready();
    const no = (why: string, cup: Partial<CupView>): void => { r.cup(cup); expect(r.svc.canInvite(), why).toBe(false); r.host(); expect(r.svc.canInvite()).toBe(true); };
    no('no host', { players: [player(1, { host: true }), player(2, { me: true })] });
    no('a guest', { players: [player(1, { host: true, me: true, guest: true })] });
    no('full', { players: [player(1, { host: true, me: true }), player(2), player(3), player(4)] });
    for (const phase of ['new', 'connecting', 'running', 'over', 'ended'] as const) no(phase, { phase });
    r.flags.signedIn = false; expect(r.svc.canInvite()).toBe(false);
  });
  it('sees the friends who are online first, then those in a match, and asks each once per room', () => {
    const r = rig(); r.host(); r.ready(); r.see({ presence: { [ADA]: 'match', [BO]: 'online' } });
    expect(r.svc.friends().map(f => [f.name, f.state])).toEqual([['Bo', 'online'], ['Ada', 'match']]);
    r.svc.invite(BO); r.svc.invite(BO); r.svc.invite(ADA); r.svc.invite(CY); r.svc.invite('StrangerPublicId000001');
    expect(r.sent).toEqual([{ t: 'tour-invite', publicId: BO, room: ROOM }]); expect(invited(r)).toEqual([BO]);
    r.host(OTHER); expect(invited(r)).toEqual([]);
    r.svc.invite(BO); expect(r.sent.at(-1)).toEqual({ t: 'tour-invite', publicId: BO, room: OTHER });
  });
  it('an error puts the button back and says why, until the next invitation', () => {
    const r = rig(); r.host(); r.ready();
    for (const reason of ['offline', 'busy', 'rate-limited', 'unavailable'] as const) {
      r.svc.invite(ADA); expect(r.svc.problem()).toBeNull(); expect(invited(r)).toEqual([ADA]);
      r.fail(reason); expect(r.svc.problem()).toMatchObject({ name: 'Ada', reason }); expect(invited(r)).toEqual([]);
    }
    expect(r.sent).toHaveLength(4);
    r.svc.opened(); expect(r.svc.problem()).toBeNull(); expect(r.poll).toHaveBeenCalledTimes(1);
  });
  it('an error nobody waits for changes nothing, and a message that did not leave is no invitation', () => {
    const r = rig(); r.host(); r.ready(); r.fail('busy'); expect(r.svc.problem()).toBeNull();
    r.svc.invite(ADA); r.host(OTHER); r.fail('busy'); expect(r.svc.problem()).toBeNull();
    r.flags.online = false; r.svc.invite(ADA); expect(invited(r)).toEqual([]);
  });
  it('draws the list again when a friend comes or goes, and only then', () => {
    const r = rig(); r.host(); r.ready(); r.svc.update(); r.changed.mockClear();
    r.svc.update(); expect(r.changed).not.toHaveBeenCalled();
    r.see({ presence: {} }); r.svc.update(); r.svc.update(); expect(r.changed).toHaveBeenCalledTimes(1);
  });
});

describe('the host, later', () => {
  it('may ask a friend again after the time of the offer', () => {
    const r = rig(); r.host(); r.ready(); r.svc.invite(ADA); expect(invited(r)).toEqual([ADA]);
    r.flags.now += TOUR_OFFER_MS - 1; r.svc.update(); r.svc.invite(ADA); expect(r.sent).toHaveLength(1);
    const drawn = r.changed.mock.calls.length;
    r.flags.now += 1; r.svc.update(); expect(invited(r)).toEqual([]); expect(r.changed.mock.calls.length).toBe(drawn + 1);
    r.svc.invite(ADA); expect(r.sent).toHaveLength(2);
  });
});
describe('the friend', () => {
  it('sees who invites and to what, and joins with the token of the room', () => {
    const r = rig(); r.ready(); r.offer();
    expect(r.svc.offer()).toMatchObject({ name: 'Ada', taken: 3, settings: { places: 8, rules: RULES } });
    r.svc.accept();
    expect(r.join).toHaveBeenCalledExactlyOnceWith(ROOM); expect(r.svc.offer()).toBeNull(); expect(r.sent).toEqual([]);
  });
  it('a "no" tells the server which host asked', () => {
    const r = rig(); r.ready(); r.offer(); r.svc.decline(); r.svc.decline();
    expect(r.sent).toEqual([{ t: 'tour-decline', publicId: ADA }]); expect(r.svc.offer()).toBeNull(); expect(r.join).not.toHaveBeenCalled();
  });
  it('gets no offer in a match, on a hidden page, as a hidden or signed-out player, or with a place in a tournament', () => {
    const cases: [string, (r: ReturnType<typeof rig>) => void][] = [
      ['match', r => { r.flags.inMatch = true; }], ['hidden page', r => { r.flags.visible = false; }], ['signed out', r => { r.flags.signedIn = false; }],
      ['hidden status', r => { r.see({ ownPresence: { state: 'online', showStatus: false } }); }], ['match on another device', r => { r.see({ ownPresence: { state: 'match', showStatus: true } }); }],
      ['tournament', r => { r.cup({ phase: 'running', token: OTHER }); }], ['own waiting room', r => { r.host(OTHER); }], ['joining', r => { r.cup({ phase: 'connecting', token: OTHER }); }],
    ];
    for (const [why, set] of cases) {
      const before = rig(); before.ready(); set(before); before.offer(); expect(before.svc.offer(), why).toBeNull();
      // One that stands already goes away without an answer.
      const after = rig(); after.ready(); after.offer(); set(after); after.svc.accept(); expect(after.join, why).not.toHaveBeenCalled();
      after.svc.update(); expect(after.svc.offer(), why).toBeNull(); expect(after.sent, why).toEqual([]);
    }
  });
  it('gets no offer from a stranger, for the room it is in, with unknown rules, or before the server named the feature', () => {
    const r = rig(); r.offer(); expect(r.svc.offer()).toBeNull();
    r.ready(); r.offer('StrangerPublicId000001'); r.offer(ADA, ROOM, { rules: 'nonsense' }); expect(r.svc.offer()).toBeNull();
    r.host(); r.offer(); expect(r.svc.offer()).toBeNull();
    r.cup({ phase: 'ended' }); r.offer(); expect(r.svc.offer(), 'removed from this room').not.toBeNull();
  });
  it('answers the first host before the next one; the same host may renew the offer', () => {
    const r = rig(); r.ready(); r.offer(); r.offer(BO, OTHER); expect(r.svc.offer()?.name).toBe('Ada');
    r.offer(ADA, OTHER, { taken: 5 }); expect(r.svc.offer()?.taken).toBe(5);
    r.svc.accept(); expect(r.join).toHaveBeenCalledWith(OTHER);
  });
  it('waits behind another dialog, an open layer or a hidden menu, and shows as soon as nothing is in the way', () => {
    const ways: [string, Partial<ReturnType<typeof rig>['flags']>, Partial<ReturnType<typeof rig>['flags']>][] = [['challenge', { blocked: true }, { blocked: false }], ['layer', { layers: 1 }, { layers: 0 }], ['hidden menu', { menu: false }, { menu: true }]];
    for (const [why, on, off] of ways) {
      const r = rig(); r.ready(); Object.assign(r.flags, on); r.offer();
      expect(r.svc.offer(), why).toBeNull(); expect(r.changed, why).toHaveBeenCalledTimes(1);
      r.svc.accept(); r.svc.decline(); expect(r.join, why).not.toHaveBeenCalled(); expect(r.sent, why).toEqual([]);
      Object.assign(r.flags, off); r.svc.update(); expect(r.svc.offer()?.name, why).toBe('Ada');
      // Its own dialog is a layer too and does not hide it.
      r.flags.layers = 1; r.svc.update(); expect(r.svc.offer(), why).not.toBeNull();
      r.flags.menu = false; r.svc.update(); expect(r.svc.offer(), why).toBeNull(); expect(r.sent, why).toEqual([]);
    }
  });
  it('ends without an answer after its time; the same host starts the time again', () => {
    const r = rig(); r.ready(); r.offer();
    r.flags.now += TOUR_OFFER_MS - 1; r.svc.update(); r.offer();
    r.flags.now += TOUR_OFFER_MS - 1; r.svc.update(); expect(r.svc.offer()).not.toBeNull();
    r.flags.now += 1; r.svc.accept(); expect(r.join).not.toHaveBeenCalled();
    r.svc.update(); expect(r.svc.offer()).toBeNull(); expect(r.sent).toEqual([]);
  });
  it('that waited shows only with enough time left to answer', () => {
    for (const [left, shows] of [[TOUR_OFFER_LEAST_MS, true], [TOUR_OFFER_LEAST_MS - 1, false]] as const) {
      const r = rig(); r.ready(); r.flags.layers = 1; r.offer();
      r.flags.now += TOUR_OFFER_MS - left; r.svc.update(); r.flags.layers = 0; r.svc.update();
      expect(r.svc.offer() !== null, `${left} ms`).toBe(shows);
      // One on the screen stays until its end.
      if (shows) { r.flags.now += left - 1; r.svc.update(); expect(r.svc.offer()).not.toBeNull(); }
      expect(r.sent).toEqual([]);
    }
  });
  it('a lost connection or another account takes the offer away without an answer', () => {
    const r = rig(); r.ready(); r.offer(); r.svc.connected(false); expect(r.svc.offer()).toBeNull();
    r.ready(); r.offer(); r.svc.reset(); expect(r.svc.offer()).toBeNull();
    expect(r.sent).toEqual([]);
  });
});
