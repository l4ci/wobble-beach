import { describe, expect, it } from 'vitest';
import type { PublicProfile } from '@wobble/shared/protocol';
import type { AccountReply, AccountRequests } from '../../../src/app/account-request';
import { readPublicProfile } from '../../../src/app/public-profile';
import { memoryAccount, replyOf as reply, type SentRequest } from './memory-account';

const ID = 'AbCdEfGhIjKlMnOpQrStUv';
const PROFILE: PublicProfile = { name: 'Ada', country: 'DE', level: 12, rating: 1688, provisional: false, rank: 2 };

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
  it('never throws: a rejected send reads offline', async () => {
    const port: Pick<AccountRequests, 'send'> = { send: () => Promise.reject(new Error('network')) };
    expect(await readPublicProfile(port, ID)).toEqual({ state: 'offline' });
  });
});
