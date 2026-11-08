import { describe, expect, it } from 'vitest';
import { AccountSaveError } from '../src/account-save-store';
import { AuthError, type Surface } from '../src/http/auth';
import { errorReply } from '../src/http/errors';
import { CloudDeletedError, CloudUnavailableError, QuotaError } from '../src/store';

type Code = AccountSaveError['code'];
const codes: Code[] = ['conflict', 'account-linked', 'device-unlinked', 'unauthorized', 'not-found', 'invalid-choice'];

describe('errorReply', () => {
  it('maps the family-independent domain errors', () => {
    expect(errorReply(new CloudDeletedError())).toEqual({ status: 410, body: { error: 'cloud-deleted' } });
    expect(errorReply(new CloudUnavailableError())).toEqual({ status: 503, body: { error: 'cloud-unavailable' } });
    expect(errorReply(new QuotaError('x'))).toEqual({ status: 507, body: { error: 'quota' } });
    expect(errorReply(new QuotaError('x', 'replay-too-large'))).toEqual({ status: 413, body: { error: 'replay-too-large' } });
    expect(errorReply(new AuthError(429, 'rate-limit', { 'Retry-After': '60' }))).toEqual({ status: 429, body: { error: 'rate-limit' }, headers: { 'Retry-After': '60' } });
    expect(errorReply(new AuthError(403, 'csrf'))).toEqual({ status: 403, body: { error: 'csrf' } });
  });
  it('leaves other errors to Fastify', () => {
    expect(errorReply(new Error('boom'))).toBeNull();
    expect(errorReply('x')).toBeNull();
  });
  const expected: Record<Surface, Record<Code, [number, string]>> = {
    device: { conflict: [409, 'conflict'], 'account-linked': [409, 'account-linked'], 'device-unlinked': [409, 'device-unlinked'], unauthorized: [409, 'unauthorized'], 'not-found': [409, 'not-found'], 'invalid-choice': [409, 'invalid-choice'] },
    saves: { conflict: [409, 'conflict'], 'account-linked': [409, 'account-linked'], 'device-unlinked': [409, 'device-unlinked'], unauthorized: [401, 'unauthorized'], 'not-found': [404, 'not-found'], 'invalid-choice': [400, 'invalid-choice'] },
    replays: { conflict: [409, 'conflict'], 'account-linked': [409, 'account-linked'], 'device-unlinked': [409, 'device-unlinked'], unauthorized: [401, 'unauthorized'], 'not-found': [409, 'not-found'], 'invalid-choice': [409, 'invalid-choice'] },
    deletion: { conflict: [400, 'invalid-delete-link'], 'account-linked': [400, 'invalid-delete-link'], 'device-unlinked': [400, 'invalid-delete-link'], unauthorized: [401, 'unauthorized'], 'not-found': [400, 'invalid-delete-link'], 'invalid-choice': [400, 'invalid-delete-link'] },
  };
  for (const surface of Object.keys(expected) as Surface[]) {
    it(`reads every AccountSaveError code on the ${surface} surface`, () => {
      for (const code of codes) {
        const [status, error] = expected[surface][code];
        expect(errorReply(new AccountSaveError(code), surface), `${surface}/${code}`).toEqual({ status, body: { error } });
      }
    });
  }
});
