import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { AccountSaveError } from '../src/account-save-store';
import { AuthError, type Surface } from '../src/http/auth';
import { errorHandler, errorReply } from '../src/http/errors';
import { memoryStore } from '../src/memory-store';
import { CloudDeletedError, CloudUnavailableError, QuotaError } from '../src/store';

type Code = AccountSaveError['code'];
const codes: Code[] = ['conflict', 'account-linked', 'device-unlinked', 'unauthorized', 'invalid-choice'];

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
  it('leaves an AccountSaveError on a route without a surface to Fastify (500, as before the table)', () => {
    expect(errorReply(new AccountSaveError('conflict'))).toBeNull();
  });
  it('the error handler passes it on: no surface, no 409', async () => {
    const app = Fastify();
    app.setErrorHandler(errorHandler({ store: memoryStore(), hashSecret: s => s }));
    app.get('/x', async () => { throw new AccountSaveError('conflict'); });
    expect((await app.inject({ url: '/x' })).statusCode).toBe(500);
  });
  it('answers an unexpected error with 500 {error:internal} and logs the detail', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = Fastify();
    app.setErrorHandler(errorHandler({ store: memoryStore(), hashSecret: s => s }));
    app.get('/x', async () => { throw Object.assign(new Error('invalid byte sequence'), { code: '22021' }); });
    const res = await app.inject({ url: '/x' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'internal' });
    expect(res.body).not.toMatch(/22021|invalid byte/);
    expect(String(log.mock.calls[0]![0])).toMatch(/22021.*invalid byte sequence|invalid byte sequence.*22021/);
    log.mockRestore();
  });
  const expected: Record<Surface, Record<Code, [number, string]>> = {
    device: { conflict: [409, 'conflict'], 'account-linked': [409, 'account-linked'], 'device-unlinked': [409, 'device-unlinked'], unauthorized: [409, 'unauthorized'], 'invalid-choice': [409, 'invalid-choice'], implausible: [409, 'implausible'] },
    saves: { conflict: [409, 'conflict'], 'account-linked': [409, 'account-linked'], 'device-unlinked': [409, 'device-unlinked'], unauthorized: [401, 'unauthorized'], 'invalid-choice': [400, 'invalid-choice'], implausible: [400, 'implausible'] },
    replays: { conflict: [409, 'conflict'], 'account-linked': [409, 'account-linked'], 'device-unlinked': [409, 'device-unlinked'], unauthorized: [401, 'unauthorized'], 'invalid-choice': [400, 'invalid-choice'], implausible: [400, 'implausible'] },
    board: { conflict: [409, 'conflict'], 'account-linked': [409, 'account-linked'], 'device-unlinked': [409, 'device-unlinked'], unauthorized: [401, 'unauthorized'], 'invalid-choice': [400, 'invalid-choice'], implausible: [400, 'implausible'] },
    rating: { conflict: [409, 'conflict'], 'account-linked': [409, 'account-linked'], 'device-unlinked': [409, 'device-unlinked'], unauthorized: [401, 'unauthorized'], 'invalid-choice': [400, 'invalid-choice'], implausible: [400, 'implausible'] },
    matches: { conflict: [409, 'conflict'], 'account-linked': [409, 'account-linked'], 'device-unlinked': [409, 'device-unlinked'], unauthorized: [401, 'unauthorized'], 'invalid-choice': [400, 'invalid-choice'], implausible: [400, 'implausible'] },
    deletion: { conflict: [400, 'invalid-delete-link'], 'account-linked': [400, 'invalid-delete-link'], 'device-unlinked': [400, 'invalid-delete-link'], unauthorized: [401, 'unauthorized'], 'invalid-choice': [400, 'invalid-delete-link'], implausible: [400, 'invalid-delete-link'] },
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
