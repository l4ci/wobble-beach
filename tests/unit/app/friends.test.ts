import { describe, expect, it, vi } from 'vitest';
import type { FriendsReply } from '@wobble/shared/protocol';
import { createFriends, FRIENDS_POLL_MIN_MS } from '../../../src/app/friends';
import { SIM_VERSION } from '../../../src/sim/version';
import { memoryAccount, replyOf as reply, type SentRequest } from './memory-account';
import type { AccountReply } from '../../../src/app/account-request';

const ID = 'AbCdEfGhIjKlMnOpQrStUv';
const player = (name: string, publicId = ID) => ({ publicId, name, country: 'DE', level: 7, look: null });
const REPLY: FriendsReply = {
  friends: [{ ...player('Ada'), score: { won: 2, lost: 1 } }], incoming: [{ player: player('Bo', 'BoBoBoBoBoBoBoBoBoBoBo'), at: 5 }], outgoing: [], allowRequests: true,
};

function setup(answer: (s: SentRequest) => AccountReply | Promise<AccountReply> = () => reply(200, REPLY), opts: { signedIn?: boolean; api?: boolean } = {}) {
  let signedIn = opts.signedIn ?? true, now = 1_000_000;
  const m = memoryAccount(answer, () => signedIn);
  const changed = vi.fn();
  const svc = createFriends({ api: opts.api === false ? null : m.api, signedIn: () => signedIn, changed, now: () => now });
  return { svc, sent: m.requests, changed, signOut: () => { signedIn = false; }, tick: (ms: number) => { now += ms; } };
}

describe('2895 the match of a friend', () => {
  const match = (id: string, sim = SIM_VERSION) => ({ id, sim });
  it('is there while the friend plays it, unless this version cannot play it', async () => {
    const s = setup(); await s.svc.refresh();
    s.svc.setPresence(ID, 'match'); s.svc.setMatch(ID, match('m1'));
    expect(s.svc.view().watch).toEqual({ [ID]: 'm1' });
    const n = s.changed.mock.calls.length; s.svc.setMatch(ID, match('m1')); expect(s.changed).toHaveBeenCalledTimes(n);
    s.svc.setMatch(ID, match('m2', SIM_VERSION + 1)); expect(s.svc.view().watch).toEqual({});
    s.svc.setMatch(ID, match('m3')); s.svc.setMatch(ID, null); expect(s.svc.view().watch).toEqual({});
  });
  it.each<[string, (s: ReturnType<typeof setup>) => unknown]>([
    ['goes offline', s => s.svc.setPresence(ID, 'offline')], ['is no friend any more', s => { REPLIES.friends = []; return s.svc.refresh(); }],
    ['is not heard of, because the connection is gone', s => s.svc.clearPresence()], ['belongs to another account', s => s.svc.connect()],
  ])('is gone when the friend %s', async (_, happens) => {
    REPLIES.friends = REPLY.friends;
    const s = setup(() => reply(200, REPLIES)); await s.svc.refresh();
    s.svc.setPresence(ID, 'match'); s.svc.setMatch(ID, match('m1'));
    await happens(s);
    expect(s.svc.view().watch ?? {}).toEqual({});
  });
  const REPLIES: FriendsReply = { ...REPLY };
});

describe('3067 the player search', () => {
  const FOUND = { players: [{ player: player('Mala'), relation: 'none' }] };
  it('sends the text in the body and answers the players', async () => {
    const s = setup(() => reply(200, FOUND));
    expect(await s.svc.search('Mal#1234')).toEqual({ state: 'found', players: FOUND.players });
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]).toMatchObject({ method: 'POST', path: '/account/friends/search', body: { q: 'Mal#1234' } });
    expect(s.changed).not.toHaveBeenCalled();
  });
  it.each([[429, { error: 'rate-limit' }, 'limited'], [503, { error: 'cloud-unavailable' }, 'offline'], [404, {}, 'offline'], [200, { players: 'no' }, 'offline']] as const)('a %i answer %j reads as %s', async (status, body, state) => {
    expect(await setup(() => reply(status, body)).svc.search('Mal')).toEqual({ state });
  });
  it('sends nothing without a session, and an answer for the last account is stale', async () => {
    const out = setup(undefined, { signedIn: false });
    expect(await out.svc.search('Mal')).toEqual({ state: 'offline' });
    expect(out.sent).toEqual([]);
    let release!: (r: AccountReply) => void;
    const s = setup(() => new Promise<AccountReply>(resolve => { release = resolve; }));
    const asked = s.svc.search('Mal');
    s.svc.connect(); release(reply(200, FOUND));
    expect(await asked).toEqual({ state: 'stale' });
  });
});

describe('2327 friends presence', () => {
  it('publishes own aggregate changes once without a read and clears them even without friend states', () => {
    const s = setup();
    const snapshot = { state: 'match' as const, showStatus: false };
    s.svc.setOwnPresence(snapshot);
    snapshot.showStatus = true;
    expect(s.svc.view().ownPresence).toEqual({ state: 'match', showStatus: false });
    s.svc.setOwnPresence({ state: 'match', showStatus: false });
    expect(s.changed).toHaveBeenCalledTimes(1);
    expect(s.sent).toEqual([]);
    s.svc.clearPresence();
    expect(s.svc.view().ownPresence).toBeUndefined();
    expect(s.changed).toHaveBeenCalledTimes(2);
    s.svc.setOwnPresence({ state: 'online', showStatus: true });
    s.svc.connect();
    expect(s.svc.view().ownPresence).toBeUndefined();
  });

  it('overlays the socket visibility setting when an older HTTP read finishes after it', async () => {
    let release!: (r: AccountReply) => void;
    const s = setup(() => new Promise<AccountReply>(resolve => { release = resolve; }));
    const read = s.svc.refresh();
    s.svc.setOwnPresence({ state: 'match', showStatus: false });
    release(reply(200, { ...REPLY, showStatus: true })); await read;
    expect(s.svc.view().reply?.showStatus).toBe(false);
    expect(s.svc.view().ownPresence).toEqual({ state: 'match', showStatus: false });
    s.svc.setOwnPresence({ state: 'online', showStatus: true });
    const next = s.svc.refresh();
    release(reply(200, { ...REPLY, showStatus: false })); await next;
    expect(s.svc.view().reply?.showStatus).toBe(true);
    expect(s.sent).toHaveLength(2);
    s.svc.setOwnPresence(undefined);
    expect(s.svc.view().ownPresence).toBeUndefined();
    expect(s.svc.view().reply?.showStatus).toBe(false);
  });

  it('keeps own aggregate absent with an older server and hides it when signed out', async () => {
    const s = setup(); await s.svc.refresh();
    expect(s.svc.view()).not.toHaveProperty('ownPresence');
    s.svc.setOwnPresence({ state: 'online', showStatus: true });
    s.signOut();
    expect(s.svc.view()).not.toHaveProperty('ownPresence');
  });

  it('counts friends online or in a match, keeps no offline entry and clears on an identity change', async () => {
    const s = setup();
    await s.svc.refresh();
    expect(s.svc.online()).toBe(0);
    s.changed.mockClear();
    s.svc.setPresence(ID, 'match');
    expect(s.svc.view().presence).toEqual({ [ID]: 'match' });
    expect(s.svc.online()).toBe(1);
    expect(s.changed).toHaveBeenCalledOnce();
    s.svc.setPresence(ID, 'match');
    expect(s.changed).toHaveBeenCalledOnce();
    // A state of a player who is not in the list (a request) does not count.
    s.svc.setPresence('BoBoBoBoBoBoBoBoBoBoBo', 'online');
    expect(s.svc.online()).toBe(1);
    s.svc.setPresence(ID, 'offline');
    expect(s.svc.view().presence).toEqual({ BoBoBoBoBoBoBoBoBoBoBo: 'online' });
    s.svc.clearPresence();
    expect(s.svc.view().presence).toEqual({});
    s.svc.setPresence(ID, 'online');
    s.svc.connect();
    expect(s.svc.view().presence).toEqual({});
    s.signOut();
    expect(s.svc.online()).toBe(0);
  });
  it('B5 a friend who left the list loses its state, so a re-friend shows no stale online', async () => {
    let answer: FriendsReply = REPLY;
    const s = setup(() => reply(200, answer));
    await s.svc.refresh();
    s.svc.setPresence(ID, 'online');
    answer = { ...REPLY, friends: [] };
    await s.svc.refresh();
    expect(s.svc.view().presence).toEqual({});
    answer = REPLY;
    await s.svc.refresh();
    expect(s.svc.online()).toBe(0);
  });
  it('B5 a state that arrives while a read runs survives that read, even if the read lacks the new friend', async () => {
    let release: (r: AccountReply) => void = () => {};
    const s = setup(() => new Promise<AccountReply>(res => { release = res; }));
    const read = s.svc.refresh();
    // The new friend's state arrives after the read started; the read answers the list from before the friendship.
    s.svc.setPresence(ID, 'online');
    release(reply(200, { ...REPLY, friends: [] }));
    await read;
    expect(s.svc.view().presence).toEqual({ [ID]: 'online' });
  });
  it('the status switch is PUT /account/presence/settings', async () => {
    const s = setup(r => r.method === 'PUT' ? { kind: 'ok', status: 204, body: undefined } : reply(200, REPLY));
    expect(await s.svc.setShowStatus(false)).toEqual({ ok: true, result: 'done' });
    expect(s.sent[0]).toEqual({ method: 'PUT', path: '/account/presence/settings', body: { showStatus: false } });
  });
});

describe('2326 friends service', () => {
  it('is off without an account API or a session and sends nothing', async () => {
    for (const s of [setup(undefined, { api: false }), setup(undefined, { signedIn: false })]) {
      await s.svc.refresh();
      expect(s.svc.view().status).toBe('off');
      expect(s.svc.incoming()).toBe(0);
      expect(s.sent).toEqual([]);
    }
  });
  it('reads GET /account/friends: loading, then ready with the reply and the incoming count', async () => {
    const s = setup();
    const p = s.svc.refresh();
    expect(s.svc.view().status).toBe('loading');
    await p;
    expect(s.svc.view()).toEqual({ status: 'ready', reply: REPLY, pending: [], presence: {}, watch: {} });
    expect(s.svc.incoming()).toBe(1);
    expect(s.sent).toEqual([{ method: 'GET', path: '/account/friends', body: null }]);
    expect(s.changed).toHaveBeenCalled();
  });
  it('a failed or invalid read is error; a background failure keeps the last reply', async () => {
    let answer = reply(500);
    const s = setup(() => answer);
    await s.svc.refresh();
    expect(s.svc.view().status).toBe('error');
    answer = reply(200, REPLY); await s.svc.refresh();
    answer = reply(200, { friends: 'x' }); await s.svc.refresh({ background: true });
    expect(s.svc.view()).toMatchObject({ status: 'ready', reply: REPLY });
  });
  it('poll reads at most once per FRIENDS_POLL_MIN_MS and skips while a read is in flight', async () => {
    const s = setup();
    s.svc.poll(); s.svc.poll();
    await vi.waitFor(() => expect(s.svc.view().status).toBe('ready'));
    s.svc.poll();
    expect(s.sent).toHaveLength(1);
    s.tick(FRIENDS_POLL_MIN_MS);
    s.svc.poll();
    expect(s.sent).toHaveLength(2);
  });
  it('a reply after connect (identity change) is dropped', async () => {
    let release: (r: AccountReply) => void = () => {};
    const s = setup(() => new Promise<AccountReply>(r => { release = r; }));
    const p = s.svc.refresh();
    s.svc.connect();
    release(reply(200, REPLY)); await p;
    expect(s.svc.view().reply).toBeNull();
  });
  it('send posts the public id and answers sent or accepted, then reads the list again', async () => {
    const s = setup(r => (r.method === 'POST' ? reply(200, { result: 'accepted' }) : reply(200, REPLY)));
    expect(await s.svc.send(ID)).toEqual({ ok: true, result: 'accepted' });
    expect(s.sent[0]).toEqual({ method: 'POST', path: '/account/friends/requests', body: { publicId: ID } });
    await vi.waitFor(() => expect(s.sent.map(r => r.method)).toEqual(['POST', 'GET']));
  });
  it('maps a refusal body to its code and anything else to offline', async () => {
    let answer = reply(409, { error: 'cooldown' });
    const s = setup(() => answer);
    expect(await s.svc.send(ID)).toEqual({ ok: false, error: 'cooldown' });
    for (const r of [reply(0), reply(500), reply(409, { error: 'odd' }), reply(200, { result: 'maybe' })]) {
      answer = r;
      expect(await s.svc.send(ID), JSON.stringify(r)).toEqual({ ok: false, error: 'offline' });
    }
  });
  it('accept, decline, withdraw, remove and the switch use their routes; the public id is pending meanwhile', async () => {
    const s = setup(r => (r.method === 'GET' ? reply(200, REPLY) : reply(204, null)));
    const p = s.svc.accept(ID);
    expect(s.svc.view().pending).toEqual([ID]);
    expect(await p).toEqual({ ok: true, result: 'done' });
    expect(s.svc.view().pending).toEqual([]);
    await s.svc.decline(ID); await s.svc.withdraw(ID); await s.svc.remove(ID);
    expect(await s.svc.setAllowRequests(false)).toEqual({ ok: true, result: 'done' });
    expect(s.sent.filter(r => r.method !== 'GET')).toEqual([
      { method: 'POST', path: `/account/friends/requests/${ID}/accept`, body: null },
      { method: 'POST', path: `/account/friends/requests/${ID}/decline`, body: null },
      { method: 'DELETE', path: `/account/friends/requests/${ID}`, body: null },
      { method: 'DELETE', path: `/account/friends/${ID}`, body: null },
      { method: 'PUT', path: '/account/friends/settings', body: { allowRequests: false } },
    ]);
  });
  it('an action while signed out is refused as offline and sends nothing', async () => {
    const s = setup(undefined, { signedIn: false });
    expect(await s.svc.send(ID)).toEqual({ ok: false, error: 'offline' });
    expect(s.sent).toEqual([]);
  });

  describe('an action answering after an identity change (#2578)', () => {
    type Svc = ReturnType<typeof setup>['svc'];
    const kinds: Array<[string, (svc: Svc) => Promise<unknown>, boolean]> = [
      ['send', svc => svc.send(ID), true], ['accept', svc => svc.accept(ID), true], ['decline', svc => svc.decline(ID), true],
      ['withdraw', svc => svc.withdraw(ID), true], ['remove', svc => svc.remove(ID), true],
      ['setAllowRequests', svc => svc.setAllowRequests(false), false], ['setShowStatus', svc => svc.setShowStatus(false), false],
    ];
    const outcomes: Array<[string, (release: { resolve(r: AccountReply): void; reject(e: unknown): void }) => void]> = [
      ['success', r => r.resolve(reply(200, { result: 'sent' }))], ['refusal', r => r.resolve(reply(409, { error: 'cooldown' }))], ['throw', r => r.reject(new Error('net'))],
    ];
    for (const [kind, call, tracked] of kinds) {
      for (const [outcome, answer] of outcomes) {
        it(`${kind}: a ${outcome} after connect() is stale, starts no read and leaves the new action alone`, async () => {
          const held: Array<{ resolve(r: AccountReply): void; reject(e: unknown): void }> = [];
          const s = setup(r => (r.method === 'GET' ? reply(200, REPLY) : new Promise<AccountReply>((resolve, reject) => { held.push({ resolve, reject }); })));
          const old = call(s.svc);
          s.svc.connect();
          const next = call(s.svc);
          expect(held).toHaveLength(2);
          answer(held[0]!);
          expect(await old).toEqual({ ok: false, error: 'stale' });
          expect(s.sent.filter(r => r.method === 'GET')).toEqual([]);
          expect(s.svc.view().pending).toEqual(tracked ? [ID] : []);
          expect(s.svc.view().status).toBe('loading');
          held[1]!.resolve(reply(200, { result: 'sent' }));
          expect(await next).toMatchObject({ ok: true });
          expect(s.svc.view().pending).toEqual([]);
          expect(s.sent.filter(r => r.method === 'GET')).toHaveLength(1);
        });
      }
    }
    it('a refresh during a live action does not make it stale', async () => {
      let release!: (r: AccountReply) => void;
      const s = setup(r => (r.method === 'GET' ? reply(200, REPLY) : new Promise<AccountReply>(resolve => { release = resolve; })));
      const p = s.svc.accept(ID);
      await s.svc.refresh();
      release(reply(204, null));
      expect(await p).toEqual({ ok: true, result: 'done' });
      expect(s.svc.view().pending).toEqual([]);
    });
  });
});
