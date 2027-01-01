import { describe, expect, it, vi } from 'vitest';
import { encodeChallengeRules, type ChallengeClientMsg } from '@wobble/shared/protocol';
import { QUICK_RULES, type RuleInputs } from '../../../src/config/rules';
import { challengeBlocks, createChallenges, roomTaken, waitingRoom, type WaitingRoom } from '../../../src/app/challenges';
import { teamRoomRules } from '../../../src/game/team-match';
import { guestHandshake, hostHandshake } from '../../../src/net/handshake';
import { fakeLink } from '../net/fake-channel';
import type { FriendsView } from '../../../src/ui/contracts/friends';

const ID = 'AbCdEfGhIjKlMnOpQrStUv';
function rig() {
  let now = 100, busy = false, signedIn = true, visible = true;
  const view: FriendsView = { status: 'ready', reply: { friends: [{ publicId: ID, name: 'Ada', country: 'DE', level: 2, look: null, score: { won: 0, lost: 0 } }], incoming: [], outgoing: [], allowRequests: true, showStatus: true }, pending: [], presence: { [ID]: 'online' } };
  const sent: ChallengeClientMsg[] = [];
  const start = vi.fn(), changed = vi.fn();
  const service = createChallenges({ friends: () => view, signedIn: () => signedIn, visible: () => visible, inMatch: () => busy, now: () => now, send: m => { sent.push(m); return true; }, changed, start });
  const offer = () => service.receive({ t: 'challenge-offer', id: 'offer-1', publicId: ID, expiresAt: 1_020_000, serverTime: 1_000_000 });
  const pending = () => service.receive({ t: 'challenge-pending', id: 'send-1', publicId: ID, expiresAt: 1_020_000, serverTime: 1_000_000 });
  return { service, view, sent, start, changed, offer, pending, advance: (ms: number) => { now += ms; service.update(); }, busy: (v = true) => { busy = v; }, signOut: () => { signedIn = false; }, hide: () => { visible = false; } };
}

describe('3248 invitations to two against two and from a room', () => {
  const team = teamRoomRules(2, [1, 3]);
  function inRoom(rules: RuleInputs = team) {
    let room: WaitingRoom | null = { code: 'ROOM', rules }, now = 100;
    const view: FriendsView = { status: 'ready', reply: { friends: [{ publicId: ID, name: 'Ada', country: 'DE', level: 2, look: null, score: { won: 0, lost: 0 } }], incoming: [], outgoing: [], allowRequests: true, showStatus: true }, pending: [], presence: { [ID]: 'online' } };
    const sent: ChallengeClientMsg[] = [], start = vi.fn();
    const service = createChallenges({ friends: () => view, signedIn: () => true, visible: () => true, inMatch: () => false, now: () => now, send: m => { sent.push(m); return true; }, changed: () => {}, start, room: () => room });
    service.connected(true); service.receive({ t: 'challenge-teams' });
    const pending = () => service.receive({ t: 'challenge-pending', id: 'send-1', publicId: ID, expiresAt: 1_020_000, serverTime: 1_000_000 });
    const accepted = () => service.receive({ t: 'challenge-accepted', id: 'send-1', code: 'WXYZ', role: 'host', seat: 'seat' });
    return { service, sent, start, pending, accepted, room: (next: WaitingRoom | null) => { room = next; now += 1; service.update(); } };
  }

  it('sends a team code only to a server that said it knows them', () => {
    const r = rig(); r.service.connected(true); r.service.send(ID);
    r.service.confirm(team);
    expect(r.sent).toEqual([]);
    expect(r.service.view().state).toBe('unavailable');
    r.service.dismiss(); r.service.receive({ t: 'challenge-teams' }); r.service.send(ID); r.service.confirm(team);
    expect(r.sent).toEqual([{ t: 'challenge-send', publicId: ID, rules: '3132' }]);
    r.service.connected(false); r.service.connected(true);
    expect(r.service.canTeam()).toBe(false);
  });

  it('reads a team offer as the rules of the team room', () => {
    const r = rig(); r.service.connected(true);
    r.service.receive({ t: 'challenge-offer', id: 'offer-1', publicId: ID, expiresAt: 20_000, serverTime: 0, rules: '3132' });
    expect(r.service.view()).toMatchObject({ state: 'incoming', rules: team });
    r.service.accept();
    r.service.receive({ t: 'challenge-accepted', id: 'offer-1', code: 'WXYZ', role: 'guest', seat: 'seat' });
    expect(r.start).toHaveBeenCalledExactlyOnceWith({ code: 'WXYZ', seat: 'seat', role: 'guest', rules: team });
  });

  it('invites from a room without a draft and starts with the line-up of that moment', () => {
    const r = inRoom();
    expect(r.service.canInvite(ID)).toBe(true);
    r.service.invite(ID);
    expect(r.sent).toEqual([{ t: 'challenge-send', publicId: ID, rules: '3132' }]);
    r.pending();
    r.room({ code: 'ROOM', rules: teamRoomRules(0, [2, 3]) });
    r.accepted();
    expect(r.start).toHaveBeenCalledExactlyOnceWith({ code: 'WXYZ', seat: 'seat', role: 'host', rules: teamRoomRules(0, [2, 3]) });
  });

  it('a host and a guest agree when the room still holds values that Custom off leaves unused', async () => {
    const stale: RuleInputs = { ...QUICK_RULES, custom: { ...QUICK_RULES.custom, speed: 1.25 } };
    const host = inRoom(stale), guest = rig();
    host.service.invite(ID); host.pending(); host.accepted();
    guest.service.connected(true);
    const sent = host.sent[0] as Extract<ChallengeClientMsg, { t: 'challenge-send' }>;
    guest.service.receive({ t: 'challenge-offer', id: 'send-1', publicId: ID, expiresAt: 20_000, serverTime: 0, ...(sent.rules === undefined ? {} : { rules: sent.rules }) });
    guest.service.accept();
    guest.service.receive({ t: 'challenge-accepted', id: 'send-1', code: 'WXYZ', role: 'guest', seat: 'seat' });
    const played = (start: typeof guest.start) => (start.mock.calls[0]![0] as { rules: RuleInputs }).rules;
    const link = fakeLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0 }), cosmetics = { name: 'Ada', color: 'Orange', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo' as const, country: 'XX', level: null };
    const shake = hostHandshake({ channel: link.ends[0], build: 'b', rules: played(host.start), seed: 5, daytime: 'noon', seasons: [], cosmetics, now: () => 0 });
    const joined = guestHandshake({ channel: link.ends[1], build: 'b', cosmetics, expectRules: played(guest.start), hostLineUp: true });
    const errors: unknown[] = [];
    for (const p of [shake.result, joined.preview, joined.started]) p.catch(e => { errors.push(e); });
    for (let i = 0; i < 20; i++) { link.advance(); await Promise.resolve(); await Promise.resolve(); }
    expect(errors).toEqual([]);
    await expect(shake.result).resolves.toMatchObject({ rules: played(guest.start) });
  });

  it('uses the rules of a one against one room', () => {
    const rules: RuleInputs = { ...QUICK_RULES, setsMode: 3 };
    const r = inRoom(rules);
    r.service.invite(ID);
    expect(r.sent).toEqual([{ t: 'challenge-send', publicId: ID, rules: encodeChallengeRules(rules) }]);
  });

  it.each([null, { code: 'NEXT', rules: team }])('ends the invitation when its room stops waiting (%j)', next => {
    const r = inRoom(); r.service.invite(ID); r.pending();
    r.room(next); r.room(next);
    expect(r.sent.slice(1)).toEqual([{ t: 'challenge-cancel', id: 'send-1' }]);
    r.service.receive({ t: 'challenge-ended', id: 'send-1', reason: 'cancelled' });
    expect(r.service.view().state).toBe('idle');
  });

  it('cancels as soon as the id is known, and an answer that came first starts nothing', () => {
    const r = inRoom(); r.service.invite(ID);
    r.room(null);
    expect(r.sent).toHaveLength(1);
    r.pending();
    expect(r.sent.at(-1)).toEqual({ t: 'challenge-cancel', id: 'send-1' });
    r.accepted();
    expect(r.start).not.toHaveBeenCalled();
    expect(r.service.view().state).toBe('idle');
  });

  it('marks an invitation from a room, and its answer goes with the room', () => {
    const r = inRoom(); r.service.invite(ID); r.pending();
    expect(r.service.view()).toMatchObject({ state: 'waiting', invited: ID });
    r.service.receive({ t: 'challenge-ended', id: 'send-1', reason: 'declined' });
    expect(r.service.view()).toMatchObject({ state: 'declined', invited: ID });
    r.room(null);
    expect(r.service.view()).toEqual({ state: 'idle', name: '', seconds: 0 });
  });

  it('keeps a draft from the friends list unmarked and sends the standard team room', () => {
    const r = rig(); r.service.connected(true); r.service.receive({ t: 'challenge-teams' });
    r.service.send(ID); r.service.confirmTeam();
    expect(r.sent).toEqual([{ t: 'challenge-send', publicId: ID, rules: '3201' }]);
    expect(r.service.view()).not.toHaveProperty('invited');
  });

  it('says that two against two is not possible, and sends no one against one, to a server without it', () => {
    const r = rig(); r.service.connected(true);
    r.service.send(ID); r.service.confirmTeam();
    expect(r.sent).toEqual([]);
    expect(r.service.view()).toMatchObject({ state: 'unavailable', rules: { team: expect.anything() } });
  });

  it('invites from nowhere else', () => {
    const r = inRoom(); r.room(null);
    expect(r.service.canInvite(ID)).toBe(false);
    r.service.invite(ID);
    expect(r.sent).toEqual([]);
  });

  it('finds the room only while it waits alone for somebody who has its code', () => {
    const view = (conn: object, extra: object = {}) => ({ conn: { phase: 'waiting', role: 'host', quick: false, privateRoom: false, code: 'ABCD', ...conn }, rules: QUICK_RULES, playlist: null, ...extra }) as unknown as Parameters<typeof waitingRoom>[0];
    expect(waitingRoom(view({}))).toEqual({ code: 'ABCD', rules: QUICK_RULES });
    expect(waitingRoom(view({}, { rules: team }))).toEqual({ code: 'ABCD', rules: team });
    for (const conn of [{ phase: 'found' }, { role: 'guest' }, { quick: true }, { privateRoom: true }, { code: '' }]) expect(waitingRoom(view(conn)), JSON.stringify(conn)).toBeNull();
    expect(waitingRoom(view({}, { playlist: {} }))).toBeNull();
    expect(waitingRoom(view({}, { rules: { ...QUICK_RULES, moves: 1 } }))).toBeNull();
  });
});

describe('2328 friend challenge rule choice', () => {
  it('opens a standard rule draft without spending a challenge send', () => {
    const r = rig(); r.service.connected(true);
    r.service.send(ID);
    expect(r.service.view().state).toBe('choosing');
    expect(r.sent).toEqual([]);
  });
  it('sends default Standard in the T1-compatible shape without a rules key', () => {
    const r = rig(); r.service.connected(true); r.service.send(ID); r.service.confirm(QUICK_RULES);
    expect(r.sent).toEqual([{ t: 'challenge-send', publicId: ID }]);
  });
  it('normalizes inactive Custom draft values when sending default Standard to T1', () => {
    const r = rig(); r.service.connected(true); r.service.send(ID);
    const draft: RuleInputs = { ...QUICK_RULES, custom: { ...QUICK_RULES.custom, points: 5, gravity: .7 } };
    r.service.confirm(draft);
    expect(r.sent).toEqual([{ t: 'challenge-send', publicId: ID }]);
    expect(r.service.view().rules).toEqual(QUICK_RULES);
    expect(draft.custom.gravity).toBe(.7);
  });
  it.each([{ turbo: true }, { setsMode: 3 as const }])('keeps the rule code for chosen Standard modifiers %j', modifiers => {
    const r = rig(); r.service.connected(true); r.service.send(ID);
    const chosen = { ...QUICK_RULES, ...modifiers, custom: { ...QUICK_RULES.custom } };
    r.service.confirm(chosen);
    expect(r.sent).toEqual([{ t: 'challenge-send', publicId: ID, rules: encodeChallengeRules(chosen) }]);
  });
  it('3254 names why no invitation can go out, and leaves an open dialog to say it itself', () => {
    const r = rig();
    expect(r.service.blocked()).toBe('connecting');
    r.service.connected(true);
    expect(r.service.blocked()).toBeNull();
    r.busy();
    expect(r.service.blocked()).toBe('match');
    r.busy(false);
    r.service.send(ID);
    expect(r.service.blocked()).toBeNull();
    Object.assign(r.view.reply!, { showStatus: false });
    expect(r.service.blocked()).toBe('hidden');
  });
  it('only enables online friends while our shown, connected account is outside a match', () => {
    const r = rig();
    expect(r.service.canChallenge(ID)).toBe(false);
    r.service.connected(true);
    expect(r.service.canChallenge(ID)).toBe(true);
    expect(r.service.canChallenge('stranger')).toBe(false);
    Object.assign(r.view, { presence: { [ID]: 'match' } });
    expect(r.service.canChallenge(ID)).toBe(false);
    Object.assign(r.view, { presence: { [ID]: 'online' } });
    Object.assign(r.view.reply!, { showStatus: false });
    expect(r.service.canChallenge(ID)).toBe(false);
    Object.assign(r.view.reply!, { showStatus: true });
    r.busy();
    expect(r.service.canChallenge(ID)).toBe(false);
  });
  it('sends once, waits for its server id and cancels without another account read', () => {
    const r = rig(); r.service.connected(true);
    r.service.send(ID); r.service.send(ID); r.service.confirm(QUICK_RULES); r.service.confirm(QUICK_RULES);
    expect(r.sent).toEqual([{ t: 'challenge-send', publicId: ID }]);
    expect(r.service.view()).toMatchObject({ state: 'sending', name: 'Ada', seconds: 20, rules: QUICK_RULES });
    r.pending();
    expect(r.service.view().state).toBe('waiting');
    r.service.cancel();
    expect(r.sent.at(-1)).toEqual({ t: 'challenge-cancel', id: 'send-1' });
    r.service.receive({ t: 'challenge-ended', id: 'send-1', reason: 'cancelled' });
    expect(r.service.view().state).toBe('cancelled');
  });
  it('uses the server duration despite wall-clock skew and removes the prompt after 20000ms', () => {
    const r = rig(); r.service.connected(true); r.offer();
    expect(r.service.view()).toMatchObject({ state: 'incoming', name: 'Ada', seconds: 20, rules: QUICK_RULES });
    r.advance(19_999);
    expect(r.service.view().state).toBe('incoming');
    expect(r.service.view().seconds).toBe(1);
    r.advance(1);
    expect(r.service.view().state).toBe('no-answer');
  });
  it('accepts a T1 offer without rules as Standard and starts its assigned unranked room once', () => {
    const r = rig(); r.service.connected(true); r.offer();
    expect(r.service.view().rules).toEqual(QUICK_RULES);
    r.service.accept(); r.service.accept();
    expect(r.sent).toEqual([{ t: 'challenge-answer', id: 'offer-1', accept: true }]);
    const accepted = { t: 'challenge-accepted' as const, id: 'offer-1', code: 'ABCD', role: 'guest' as const, seat: 'fake-seat-1' };
    r.service.receive(accepted); r.service.receive(accepted);
    expect(r.start).toHaveBeenCalledOnce();
    expect(r.start).toHaveBeenCalledWith({ code: 'ABCD', role: 'guest', seat: 'fake-seat-1', rules: QUICK_RULES });
  });
  it('never accepts into a match after local busy, disconnect or an identity reset', () => {
    const r = rig(); r.service.connected(true); r.offer();
    r.busy(); r.service.update();
    r.service.receive({ t: 'challenge-accepted', id: 'offer-1', code: 'ABCD', role: 'guest', seat: 'fake-seat-1' });
    expect(r.start).not.toHaveBeenCalled();
    r.busy(false); r.service.connected(false);
    expect(r.service.canChallenge(ID)).toBe(false);
    r.service.reset(); r.offer();
    expect(r.service.view().state).toBe('idle');
  });
  it.each(['busy', 'unavailable'] as const)('shows a clear %s outcome after a stale enabled button is refused', reason => {
    const r = rig(); r.service.connected(true);
    // Another device's status is unknown locally; the authoritative server still refuses the send.
    expect(r.service.canChallenge(ID)).toBe(true);
    r.service.send(ID); r.service.confirm(QUICK_RULES);
    r.service.receive({ t: 'challenge-error', reason });
    expect(r.service.view()).toMatchObject({ state: reason, name: 'Ada', seconds: 0, rules: QUICK_RULES });
    expect(r.sent).toHaveLength(1);
  });
  it('remembers cancellation before the server allocates the challenge id', () => {
    const r = rig(); r.service.connected(true); r.service.send(ID); r.service.confirm(QUICK_RULES); r.service.cancel(); r.pending();
    expect(r.sent).toEqual([{ t: 'challenge-send', publicId: ID }, { t: 'challenge-cancel', id: 'send-1' }]);
  });
  it('cancels a draft locally, and starts every new chooser at Standard', () => {
    const r = rig(); r.service.connected(true); r.service.send(ID);
    expect(r.service.view().rules).toEqual(QUICK_RULES);
    r.service.view().rules!.custom.points = 5;
    r.service.cancel();
    expect(r.service.view().state).toBe('idle');
    expect(r.sent).toEqual([]);
    r.service.send(ID);
    expect(r.service.view().rules).toEqual(QUICK_RULES);
    r.advance(40_000);
    expect(r.service.view().state).toBe('choosing');
  });
  it('rechecks friendship and shown Online at Send, and refuses invalid rule choices', () => {
    const r = rig(); r.service.connected(true); r.service.send(ID);
    Object.assign(r.view, { presence: { [ID]: 'match' } });
    r.service.confirm(QUICK_RULES);
    expect(r.service.view().state).toBe('unavailable');
    expect(r.sent).toEqual([]);
    Object.assign(r.view, { presence: { [ID]: 'online' } });
    r.service.send(ID);
    r.service.confirm({ ...QUICK_RULES, custom: { ...QUICK_RULES.custom, points: 999 } });
    expect(r.service.view().state).toBe('unavailable');
    expect(r.sent).toEqual([]);
    r.service.send(ID);
    Object.assign(r.view.reply!, { friends: [] });
    r.service.confirm(QUICK_RULES);
    expect(r.sent).toEqual([]);
  });
  it('retains the sent rule snapshot despite caller and view mutation until host acceptance', () => {
    const r = rig(); r.service.connected(true); r.service.send(ID);
    const draft: RuleInputs = { ...QUICK_RULES, turbo: true, setsMode: 5, custom: { ...QUICK_RULES.custom, on: true, gravity: .7, points: 5, jump: 1.25 } };
    const expected = structuredClone(draft);
    r.service.confirm(draft); r.pending();
    draft.custom.gravity = 1.4; draft.setsMode = 1;
    r.service.view().rules!.custom.gravity = 1;
    expect(r.sent[0]).toEqual({ t: 'challenge-send', publicId: ID, rules: encodeChallengeRules(expected) });
    r.service.receive({ t: 'challenge-accepted', id: 'send-1', code: 'ABCD', role: 'host', seat: 'fake-host-seat' });
    expect(r.start).toHaveBeenCalledWith({ code: 'ABCD', role: 'host', seat: 'fake-host-seat', rules: expected });
  });
  it.each(['declined', 'no-answer', 'cancelled'] as const)('replaces an unsent chooser and drops its draft after incoming %s', reason => {
    const r = rig(); r.service.connected(true); r.service.send(ID);
    const incoming: RuleInputs = { ...QUICK_RULES, custom: { ...QUICK_RULES.custom, on: true, ball: 1.6 } };
    r.service.receive({ t: 'challenge-offer', id: 'offer-2', publicId: ID, expiresAt: 20_000, serverTime: 0, rules: encodeChallengeRules(incoming)! });
    expect(r.service.view()).toMatchObject({ state: 'incoming', name: 'Ada', rules: incoming });
    expect(r.sent).toEqual([]);
    r.service.receive({ t: 'challenge-ended', id: 'offer-2', reason });
    r.service.dismiss();
    expect(r.service.view().state).toBe('idle');
    r.service.send(ID);
    expect(r.service.view().rules).toEqual(QUICK_RULES);
  });
  it('retains accepted incoming rules independently of the displayed rule object', () => {
    const r = rig(); r.service.connected(true);
    const incoming: RuleInputs = { ...QUICK_RULES, turbo: true, custom: { ...QUICK_RULES.custom, on: true, time: 90, touches: 99 } };
    r.service.receive({ t: 'challenge-offer', id: 'offer-2', publicId: ID, expiresAt: 20_000, serverTime: 0, rules: encodeChallengeRules(incoming)! });
    r.service.view().rules!.custom.time = 60;
    r.service.accept();
    r.service.receive({ t: 'challenge-accepted', id: 'offer-2', code: 'ABCD', role: 'guest', seat: 'fake-guest-seat' });
    expect(r.start).toHaveBeenCalledWith({ code: 'ABCD', role: 'guest', seat: 'fake-guest-seat', rules: incoming });
  });

  it('keeps the selected rules on the cancelled outcome without reusing them for a new draft', () => {
    const r = rig(); r.service.connected(true); r.service.send(ID);
    const chosen: RuleInputs = { ...QUICK_RULES, custom: { ...QUICK_RULES.custom, on: true, gravity: .7 } };
    r.service.confirm(chosen); r.pending(); r.service.cancel();
    r.service.receive({ t: 'challenge-ended', id: 'send-1', reason: 'cancelled' });
    expect(r.service.view().rules).toEqual(chosen);
    r.service.dismiss(); r.service.send(ID);
    expect(r.service.view().rules).toEqual(QUICK_RULES);
  });

  it.each([{ state: 'match', showStatus: true }, { state: 'offline', showStatus: true }, { state: 'online', showStatus: false }] as const)('disables Challenge for an ineligible own aggregate %j', ownPresence => {
    const r = rig(); r.service.connected(true);
    Object.assign(r.view, { ownPresence });
    expect(r.service.canChallenge(ID)).toBe(false);
    r.service.send(ID);
    expect(r.service.view().state).toBe('idle');
    expect(r.sent).toEqual([]);
  });
  it('uses the live own aggregate instead of a stale friends-read visibility setting', () => {
    const r = rig(); r.service.connected(true);
    Object.assign(r.view.reply!, { showStatus: false });
    Object.assign(r.view, { ownPresence: { state: 'online', showStatus: true } });
    expect(r.service.canChallenge(ID)).toBe(true);
    r.service.send(ID);
    Object.assign(r.view, { ownPresence: { state: 'match', showStatus: true } });
    r.service.confirm(QUICK_RULES);
    expect(r.sent).toEqual([]);
    expect(r.service.view().state).toBe('unavailable');
  });
  it.each(['booting', 'busy', 'hidden', 'unknown-friend'] as const)("does not auto-decline another tab's prompt when %s", condition => {
    const r = rig(); r.service.connected(true);
    if (condition === 'booting') Object.assign(r.view, { reply: undefined });
    if (condition === 'busy') r.busy();
    if (condition === 'hidden') Object.assign(r.view.reply!, { showStatus: false });
    if (condition === 'unknown-friend') Object.assign(r.view.reply!, { friends: [] });
    r.offer();
    expect(r.service.view().state).toBe('idle');
    expect(r.sent).toEqual([]);
  });
  const crossedRig = () => {
    const r = rig(); r.service.connected(true); r.service.send(ID);
    const own = { ...QUICK_RULES, custom: { ...QUICK_RULES.custom, on: true, gravity: .7 } };
    const incoming = { ...QUICK_RULES, turbo: true, custom: { ...QUICK_RULES.custom } };
    r.service.confirm(own);
    const winning = () => r.service.receive({ t: 'challenge-offer', id: 'winning', publicId: ID, expiresAt: 20_000, serverTime: 0, rules: encodeChallengeRules(incoming)! });
    return { r, incoming, winning };
  };
  it('adopts the winning crossed offer when the losing refusal arrives after it', () => {
    const { r, incoming, winning } = crossedRig();
    winning();
    expect(r.service.view()).toMatchObject({ state: 'incoming', rules: incoming });
    r.service.receive({ t: 'challenge-error', reason: 'pending' });
    expect(r.service.view()).toMatchObject({ state: 'incoming', rules: incoming });
    r.service.accept();
    r.service.receive({ t: 'challenge-accepted', id: 'winning', code: 'ABCD', role: 'guest', seat: 'fake-guest-seat' });
    expect(r.start).toHaveBeenCalledWith({ code: 'ABCD', role: 'guest', seat: 'fake-guest-seat', rules: incoming });
  });
  it('ends our send on the losing refusal first, then shows the late offer as a new prompt with its own rules', () => {
    const { r, incoming, winning } = crossedRig();
    r.service.receive({ t: 'challenge-error', reason: 'pending' });
    // The refusal is a neutral outcome, not a prompt, and nothing was cancelled on the server.
    expect(r.service.view().state).toBe('unavailable');
    expect(r.sent).toHaveLength(1);
    winning();
    expect(r.service.view()).toMatchObject({ state: 'incoming', rules: incoming });
    expect(r.sent).toHaveLength(1);
  });
  it('shows a crossed offer after Cancel as a normal incoming prompt and sends no cancel for the void send', () => {
    const { r, incoming, winning } = crossedRig();
    r.service.cancel();
    expect(r.service.view().state).toBe('sending');
    expect(r.sent).toHaveLength(1);
    winning();
    expect(r.service.view()).toMatchObject({ state: 'incoming', name: 'Ada', rules: incoming });
    // The refusal of the void send must not end the prompt, and the cancel the player asked for is not replayed onto the offer.
    r.service.receive({ t: 'challenge-error', reason: 'pending' });
    expect(r.service.view().state).toBe('incoming');
    expect(r.sent).toHaveLength(1);
    // Accept stays the player's own later press: nothing was answered for them.
    r.service.accept();
    expect(r.sent.at(-1)).toEqual({ t: 'challenge-answer', id: 'winning', accept: true });
  });
  it("shows the sender's own blocked room as a neutral outcome, not the friend as busy", () => {
    const r = rig(); r.service.connected(true); r.service.send(ID); r.service.confirm(QUICK_RULES);
    r.service.receive({ t: 'challenge-error', reason: 'unavailable' });
    expect(r.service.view().state).toBe('unavailable');
  });
  it('declines an offer whose rules it cannot read with a plain decline and shows no prompt', () => {
    const r = rig(); r.service.connected(true);
    r.service.receive({ t: 'challenge-offer', id: 'offer-1', publicId: ID, expiresAt: 1_020_000, serverTime: 1_000_000, rules: 'not-a-rule-code' });
    expect(r.service.view().state).toBe('idle');
    expect(r.sent).toEqual([{ t: 'challenge-answer', id: 'offer-1', accept: false }]);
  });
  it('keeps an acknowledged waiting challenge when an unrelated offer arrives', () => {
    const r = rig(); r.service.connected(true); r.service.send(ID); r.service.confirm(QUICK_RULES); r.pending();
    r.offer();
    expect(r.service.view().state).toBe('waiting');
    expect(r.sent).toHaveLength(1);
  });

  it.each([{ state: 'match', showStatus: true }, { state: 'online', showStatus: false }] as const)('ends our own aggregate change with a neutral unavailable outcome %j', ownPresence => {
    const r = rig(); r.service.connected(true); r.service.send(ID); r.service.confirm(QUICK_RULES); r.pending();
    Object.assign(r.view, { ownPresence });
    r.service.update();
    expect(r.service.view().state).toBe('unavailable');
    expect(r.sent.at(-1)).toEqual({ t: 'challenge-cancel', id: 'send-1' });
  });

});

describe('3210 invites to a friend whose game is closed', () => {
  function away(reaches = true) {
    let now = 100;
    const view: FriendsView = { status: 'ready', reply: null, pending: [], presence: {} };
    const base = rig().view.reply!;
    const reply = { ...base, friends: base.friends.map(f => ({ ...f, offlineInvite: reaches })) };
    const sent: ChallengeClientMsg[] = [], poll = vi.fn();
    const service = createChallenges({ friends: () => view, signedIn: () => true, visible: () => true, inMatch: () => false, now: () => now, send: m => { sent.push(m); return true; }, changed: () => {}, start: () => {}, poll });
    service.connected(true);
    return { service, sent, poll, load: () => Object.assign(view, { reply }), advance: (ms: number) => { now += ms; service.update(); } };
  }
  it('can invite an offline friend only when the server says an invite reaches them', () => {
    const on = away(), off = away(false);
    on.load(); off.load();
    expect(on.service.canChallenge(ID)).toBe(true);
    expect(off.service.canChallenge(ID)).toBe(false);
  });
  it('waits as long as the server gives', () => {
    const t = away(); t.load();
    t.service.send(ID); t.service.confirm(QUICK_RULES);
    t.service.receive({ t: 'challenge-pending', id: 'send-1', publicId: ID, expiresAt: 1_180_000, serverTime: 1_000_000 });
    expect(t.service.view()).toMatchObject({ state: 'waiting', seconds: 180 });
  });
  it('keeps an offer that came before the friends list', () => {
    const t = away();
    t.service.receive({ t: 'challenge-offer', id: 'offer-1', publicId: ID, expiresAt: 1_180_000, serverTime: 1_000_000 });
    expect(t.poll).toHaveBeenCalled();
    expect(t.service.view().state).toBe('idle');
    t.load(); t.advance(3_000);
    expect(t.service.view()).toMatchObject({ state: 'incoming', name: 'Ada', seconds: 177 });
  });
  it('drops a kept offer that ended meanwhile', () => {
    const t = away();
    t.service.receive({ t: 'challenge-offer', id: 'offer-1', publicId: ID, expiresAt: 1_180_000, serverTime: 1_000_000 });
    t.service.receive({ t: 'challenge-ended', id: 'offer-1', reason: 'cancelled' });
    t.load(); t.advance(1_000);
    expect(t.service.view().state).toBe('idle');
  });
});

describe('3248 a challenge and the own room', () => {
  const guestSits = (taken: { value: boolean }) => {
    const view: FriendsView = { status: 'ready', reply: { friends: [{ publicId: ID, name: 'Ada', country: 'DE', level: 2, look: null, score: { won: 0, lost: 0 } }], incoming: [], outgoing: [], allowRequests: true, showStatus: true }, pending: [], presence: { [ID]: 'online' } };
    const sent: ChallengeClientMsg[] = [], start = vi.fn();
    const service = createChallenges({ friends: () => view, signedIn: () => true, visible: () => true, inMatch: () => false, now: () => 100, send: m => { sent.push(m); return true; }, changed: () => {}, start, occupied: () => taken.value });
    service.connected(true);
    return { service, sent, start };
  };

  it('offers none from the friends list while a guest is in the room, and cancels an open one', () => {
    const taken = { value: false }, r = guestSits(taken);
    r.service.send(ID); r.service.confirm(QUICK_RULES);
    r.service.receive({ t: 'challenge-pending', id: 'send-1', publicId: ID, expiresAt: 1_020_000, serverTime: 1_000_000 });
    taken.value = true;
    r.service.update();
    expect(r.sent.at(-1)).toEqual({ t: 'challenge-cancel', id: 'send-1' });
    r.service.receive({ t: 'challenge-accepted', id: 'send-1', code: 'WXYZ', role: 'host', seat: 'seat' });
    expect(r.start).not.toHaveBeenCalled();
    expect(r.service.canChallenge(ID)).toBe(false);
  });

  it('finds the room taken only for a code room with a guest or one on the way', () => {
    const view = (conn: object) => ({ conn: { phase: 'waiting', quick: false, arriving: false, ...conn } }) as unknown as Parameters<typeof roomTaken>[0];
    for (const conn of [{ arriving: true }, { phase: 'connecting' }, { phase: 'found' }]) expect(roomTaken(view(conn)), JSON.stringify(conn)).toBe(true);
    for (const conn of [{}, { phase: 'idle' }, { phase: 'found', quick: true }]) expect(roomTaken(view(conn)), JSON.stringify(conn)).toBe(false);
  });

  it('lets an old answer in a room row hold back nothing', () => {
    expect(challengeBlocks({ state: 'declined', name: 'Ada', seconds: 0, invited: ID })).toBe(false);
    expect(challengeBlocks({ state: 'waiting', name: 'Ada', seconds: 9, invited: ID })).toBe(true);
    expect(challengeBlocks({ state: 'declined', name: 'Ada', seconds: 0 })).toBe(true);
    expect(challengeBlocks({ state: 'idle', name: '', seconds: 0 })).toBe(false);
  });
});
