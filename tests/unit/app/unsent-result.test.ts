import { describe, expect, it } from 'vitest';
import { unsentResult } from '../../../src/app/unsent-result';

const submission = { length: 3, body: 'abc', checksum: 7 };
const base = { accountId: 'acc', ticketId: 'T1', expiresAt: 99, submission, participants: [{ profileId: 'p1', estimate: { gold: 4, xp: 2 } }] };

describe('unsentResult', () => {
  it('builds the shape the online seat queued before: no career, no state', () => {
    expect(unsentResult(base)).toStrictEqual({ accountId: 'acc', ticketId: 'T1', submission, expiresAt: 99, participants: base.participants });
  });
  it('keeps career and state of a local match when given', () => {
    const career = { profileId: 'p1', opponentId: 'bot' };
    expect(unsentResult({ ...base, career, state: 'pending' })).toStrictEqual({ ...base, career, state: 'pending' });
  });
  it('leaves out an undefined career and state', () => {
    expect(Object.keys(unsentResult({ ...base, career: undefined, state: undefined }))).toEqual(['accountId', 'ticketId', 'submission', 'expiresAt', 'participants']);
  });
});
