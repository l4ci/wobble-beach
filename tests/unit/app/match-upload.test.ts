import { describe, expect, it } from 'vitest';
import type { MatchVerdict, TournamentRegistrationReply } from '@wobble/shared/protocol';
import type { Reply } from '../../../src/app/online/match-ticket';
import { matchSubmission, registrationOutcome, uploadOutcome } from '../../../src/app/match-upload';
import { encodeInputBody } from '../../../src/storage/input-body';
import { IDLE } from '../../../src/sim/input-frame';
import { failure } from './ticket-reply';

const verdict = (body: MatchVerdict, status = 200): Reply<MatchVerdict> => ({ ok: true, status, body });
const registered = (status: TournamentRegistrationReply['status']): Reply<TournamentRegistrationReply> => ({ ok: true, status: 200, body: { status } });

describe('uploadOutcome: one reading of a match-log upload reply for the seat, the local tickets and the result queue (#1601)', () => {
  it.each<[string, Reply<MatchVerdict>, string]>([
    ['200 accepted', verdict({ status: 'accepted', result: { winner: 0, ticks: 1 } } as MatchVerdict), 'booked'],
    ['202 pending', verdict({ status: 'pending' }, 202), 'stored'],
    ['409 ticket-used', failure(409, 'ticket-used'), 'stored'],
    ['422 rejected verdict', verdict({ status: 'rejected', reason: 'checksum' }, 422), 'final'],
    ['no reply (network)', failure(0, 'network'), 'transient'],
    ['signed out', failure(0, 'signed-out'), 'transient'],
    ['429 rate limit', failure(429, 'rate-limit'), 'transient'],
    ['500', failure(500, null), 'transient'],
    ['503 verifier busy', failure(503, 'verifier-busy'), 'transient'],
    ['409 ticket-void', failure(409, 'ticket-void'), 'final'],
    ['409 ticket-unjoined', failure(409, 'ticket-unjoined'), 'final'],
    ['410 ticket-expired', failure(410, 'ticket-expired'), 'final'],
    ['404 not-found', failure(404, 'not-found'), 'final'],
    ['413 log-too-large', failure(413, 'log-too-large'), 'final'],
    ['400 invalid-log', failure(400, 'invalid-log'), 'final'],
    ['200 bad reply: the server may have booked it', failure(200, 'bad-reply'), 'unknown'],
    ['422 bad reply', failure(422, 'bad-reply'), 'final'],
  ])('%s is %s', (_, reply, outcome) => {
    expect(uploadOutcome(reply)).toBe(outcome);
  });
});

describe('registrationOutcome: a tournament podium registration reply', () => {
  it.each<[string, Reply<TournamentRegistrationReply>, string]>([
    ['200 booked', registered('booked'), 'booked'],
    ['200 already', registered('already'), 'booked'],
    ['409 unsettled: a ticket of the bracket is not settled yet', failure(409, 'unsettled'), 'transient'],
    ['no reply', failure(0, 'network'), 'transient'],
    ['429', failure(429, 'rate-limit'), 'transient'],
    ['503', failure(503, null), 'transient'],
    ['422 refused', failure(422, 'refused'), 'final'],
    ['400 bad request', failure(400, 'invalid-registration'), 'final'],
  ])('%s is %s', (_, reply, outcome) => {
    expect(registrationOutcome(reply)).toBe(outcome);
  });
});

describe('matchSubmission: a give-up (#2410)', () => {
  const frames = [[IDLE, IDLE], [IDLE, IDLE]] as const;
  it.each([0, 1, null] as const)('carries the flag for seat %s', seat => {
    expect(matchSubmission({ frames, checksum: 5, giveUp: { seat } })).toMatchObject({ length: 2, checksum: 5, giveUp: { seat } });
  });
  it('has no flag field for a finished match', () => {
    expect(matchSubmission({ frames, checksum: 5 })).not.toHaveProperty('giveUp');
  });
});

describe('matchSubmission', () => {
  it('carries the frame count, the encoded body and the checksum as an unsigned 32-bit number', () => {
    const frames = [[IDLE, IDLE], [IDLE, IDLE]] as const;
    expect(matchSubmission({ frames, checksum: -1 })).toEqual({ length: 2, body: encodeInputBody(frames), checksum: 0xffff_ffff });
  });
});
