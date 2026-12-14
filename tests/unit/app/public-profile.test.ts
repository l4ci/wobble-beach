import { describe, expect, it } from 'vitest';
import type { PublicProfile } from '@wobble/shared/protocol';
import type { AccountReply, AccountRequests } from '../../../src/app/account-request';
import { readPublicProfile } from '../../../src/app/public-profile';
import { memoryAccount, replyOf as reply, type SentRequest } from './memory-account';

const ID = 'AbCdEfGhIjKlMnOpQrStUv';
const PROFILE: PublicProfile = {
  name: 'Ada', country: 'DE', level: 12, rating: 1688, provisional: false, rank: 2,
  stats: { matches: 48, wins: 31, bestStreak: 7, onlineWins: 12, smashes: 156, seconds: 9000 }, look: { skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' },
};

function api(answer: (s: SentRequest) => AccountReply | Promise<AccountReply>) {
  const m = memoryAccount(answer, () => false);
  return { port: m.api, sent: m.requests };
}

describe('2325 readPublicProfile', () => {
  it('reads GET /profiles/:publicId without an account and returns the checked profile', async () => {
    const a = api(() => reply(200, PROFILE));
    expect(await readPublicProfile(a.port, ID)).toEqual({ state: 'public', profile: PROFILE });
    expect(a.sent).toEqual([{ method: 'GET', path: `/profiles/${ID}`, body: null, auth: 'public' }]);
  });
  it('maps 404 to not-found', async () => {
    expect(await readPublicProfile(api(() => reply(404, { error: 'not-found' })).port, ID)).toEqual({ state: 'not-found' });
  });
  it('maps a network failure, 429, 5xx, an invalid body and a missing API to offline', async () => {
    for (const r of [reply(0), reply(429, { error: 'rate-limited' }), reply(503), reply(500), reply(200, { name: 'Ada' }), reply(200, null)]) {
      expect(await readPublicProfile(api(() => r).port, ID), JSON.stringify(r)).toEqual({ state: 'offline' });
    }
    expect(await readPublicProfile(null, ID)).toEqual({ state: 'offline' });
  });
  it('2325 T2 reads a profile without a look; a reply with odd numbers or markup in the look is offline', async () => {
    expect(await readPublicProfile(api(() => reply(200, { ...PROFILE, look: null })).port, ID)).toEqual({ state: 'public', profile: { ...PROFILE, look: null } });
    const odd = [
      { ...PROFILE, stats: undefined }, { ...PROFILE, stats: { ...PROFILE.stats, matches: -1 } }, { ...PROFILE, stats: { ...PROFILE.stats, seconds: 1.5 } },
      { ...PROFILE, look: undefined }, { ...PROFILE, look: { ...PROFILE.look, parts: ['<img src=x>'] } }, { ...PROFILE, look: { ...PROFILE.look, color: '"><b>' } },
    ];
    for (const body of odd) expect(await readPublicProfile(api(() => reply(200, body)).port, ID), JSON.stringify(body)).toEqual({ state: 'offline' });
  });
  it('never throws: a rejected send reads offline', async () => {
    const port: Pick<AccountRequests, 'send'> = { send: () => Promise.reject(new Error('network')) };
    expect(await readPublicProfile(port, ID)).toEqual({ state: 'offline' });
  });
});

describe('2326 readPublicProfile with a session', () => {
  it('sends the session when signed in and keeps relation and canRequest', async () => {
    const m = memoryAccount(() => reply(200, { ...PROFILE, relation: 'none', canRequest: true }));
    expect(await readPublicProfile(m.api, ID)).toEqual({ state: 'public', profile: { ...PROFILE, relation: 'none', canRequest: true } });
    expect(m.requests).toEqual([{ method: 'GET', path: `/profiles/${ID}`, body: null }]);
  });
  it('maps 403 friends-only to the friends-only read with name, canRequest and relation', async () => {
    const m = memoryAccount(() => reply(403, { error: 'friends-only', name: 'Ada', canRequest: true, relation: 'none' }));
    expect(await readPublicProfile(m.api, ID)).toEqual({ state: 'friends-only', name: 'Ada', canRequest: true, relation: 'none' });
    const guest = memoryAccount(() => reply(403, { error: 'friends-only', name: 'Ada', canRequest: false }), () => false);
    expect(await readPublicProfile(guest.api, ID)).toEqual({ state: 'friends-only', name: 'Ada', canRequest: false });
  });
  it('a 403 with an invalid body is offline', async () => {
    for (const body of [{ error: 'friends-only' }, { error: 'friends-only', name: '', canRequest: true }, { error: 'other' }]) {
      expect(await readPublicProfile(memoryAccount(() => reply(403, body)).api, ID), JSON.stringify(body)).toEqual({ state: 'offline' });
    }
  });
  it('a refused session (401) reads the profile again without one', async () => {
    const m = memoryAccount(s => (s.auth === 'public' ? reply(200, PROFILE) : reply(401)));
    expect(await readPublicProfile(m.api, ID)).toEqual({ state: 'public', profile: PROFILE });
    expect(m.requests.map(r => r.auth ?? 'session')).toEqual(['session', 'public']);
  });
});
