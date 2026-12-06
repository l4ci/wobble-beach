import { describe, expect, it } from 'vitest';
import { isMatchRejectReason, isMatchTicketStatus, isMatchVerdict, isMatchVoidReason, type MatchRejectReason, type MatchVoidReason } from '@wobble/shared';
import { storedVerdict, voidReasonOf, type StoredTicket } from '../src/match-store';

// #2012: the server splits a stored reason with the shared lists, so what it replays is what the client's guards accept.
const REJECTS: MatchRejectReason[] = ['no-finish', 'trailing-frames', 'checksum', 'disagree', 'too-fast', 'contradicts'];
const VOIDS: MatchVoidReason[] = ['version', 'unattested', 'untouched', 'undecided', 'simultaneous', 'diverged', 'interrupted', 'unconfirmed'];
const row = (status: StoredTicket['status'], reason: string | null): StoredTicket => ({ status, reason } as unknown as StoredTicket);

describe('2012 match reasons from the shared lists', () => {
  it('replays each stored reason only as a verdict or status the client decodes', () => {
    for (const reason of [...REJECTS, ...VOIDS, 'bogus', 'constructor', null]) {
      expect(isMatchVerdict(storedVerdict(row('rejected', reason))), String(reason)).toBe(true);
      expect(isMatchTicketStatus({ status: 'void', reason: voidReasonOf(row('void', reason)) }), String(reason)).toBe(true);
    }
  });

  it('keeps a known void reason and shows `version` for anything else', () => {
    for (const r of VOIDS) expect(voidReasonOf(row('void', r))).toBe(r);
    for (const r of [...REJECTS, null]) expect(voidReasonOf(row('void', r))).toBe('version');
  });

  it('replays a stored reject reason as the rejection', () => {
    for (const r of REJECTS) expect(storedVerdict(row('rejected', r))).toEqual({ status: 'rejected', reason: r });
  });

  it('guards name each reason once and no prototype key', () => {
    for (const r of REJECTS) expect([isMatchRejectReason(r), isMatchVoidReason(r)]).toEqual([true, false]);
    for (const r of VOIDS) expect([isMatchRejectReason(r), isMatchVoidReason(r)]).toEqual([false, true]);
    for (const v of ['constructor', 'toString', '__proto__', '', 1, null]) expect([isMatchRejectReason(v), isMatchVoidReason(v)]).toEqual([false, false]);
  });
});
