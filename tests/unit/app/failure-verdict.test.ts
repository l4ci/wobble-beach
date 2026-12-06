import { describe, expect, it } from 'vitest';
import { failureOf, failureVerdict, type FailureFacts, type FailureVerdict } from '../../../src/app/online/failure-verdict';
import { HandshakeError } from '../../../src/net/handshake';
import { ConnectError, EventConnectError } from '../../../src/net/webrtc';
import { QuickNobody, QuickUnanswered, RankedFailed } from '../../../src/app/online/quick-match';
import type { OnlineFailure } from '../../../src/config/online-view';

const base: FailureFacts = {
  failure: 'no-direct', kind: 'connect', searching: true, opened: true, paired: true,
  retryAllowed: true, ranked: false, canRetry: true, eventExpired: false, background: false,
};
const verdict = (kind: FailureVerdict['kind'], failure: FailureVerdict['failure'], unreachable = false,
  textKind: FailureVerdict['textKind'] = 'failure'): FailureVerdict => ({ kind, failure, unreachable, textKind });

const cases: { name: string; facts: Partial<FailureFacts>; expected: FailureVerdict }[] = [
  { name: 'retries a failed pairing', facts: {}, expected: verdict('retry', 'no-direct') },
  { name: 'ends after the retry budget', facts: { canRetry: false }, expected: verdict('failed', 'no-direct') },
  { name: 'obeys retry policy', facts: { retryAllowed: false }, expected: verdict('failed', 'no-direct') },
  { name: 'does not retry outside a search', facts: { searching: false }, expected: verdict('failed', 'no-direct') },
  { name: 'does not retry a full queue', facts: { failure: 'queue-full' }, expected: verdict('failed', 'queue-full') },
  { name: 'does not retry event expiry errors', facts: { failure: 'event-expired', kind: 'event' }, expected: verdict('failed', 'event-expired') },
  { name: 'does not retry event unavailability', facts: { failure: 'event-unavailable', kind: 'event' }, expected: verdict('failed', 'event-unavailable') },
  { name: 'event admission overrides a retryable failure', facts: { eventExpired: true }, expected: verdict('failed', 'event-expired') },
  { name: 'event admission overrides signaling closure before reachability', facts: { failure: 'unreachable', opened: false, eventExpired: true }, expected: verdict('failed', 'event-expired') },
  { name: 'event admission is ignored outside a search', facts: { searching: false, eventExpired: true }, expected: verdict('failed', 'no-direct') },
  { name: 'an unopened socket is unreachable', facts: { failure: 'unreachable', opened: false, paired: false }, expected: verdict('failed', 'unreachable', true) },
  { name: 'an unopened paired socket is unreachable', facts: { failure: 'unreachable', opened: false }, expected: verdict('failed', 'unreachable', true) },
  { name: 'a paired closure is unreachable but can retry', facts: { failure: 'unreachable' }, expected: verdict('retry', 'unreachable', true) },
  { name: 'a paired closure ends after its retry budget', facts: { failure: 'unreachable', canRetry: false }, expected: verdict('failed', 'unreachable', true) },
  { name: 'an opened lonely queue ends with nobody', facts: { failure: 'unreachable', paired: false }, expected: verdict('failed', 'nobody') },
  { name: 'a room closure is unreachable even without pairing', facts: { failure: 'unreachable', searching: false, paired: false }, expected: verdict('failed', 'unreachable', true) },
  { name: 'ranked converts pairing failures', facts: { ranked: true, retryAllowed: false }, expected: verdict('failed', 'ranked') },
  { name: 'ranked conversion precedes lonely queue classification', facts: { ranked: true, retryAllowed: false, failure: 'unreachable', paired: false }, expected: verdict('failed', 'ranked') },
  { name: 'ranked keeps server unreachability', facts: { ranked: true, retryAllowed: false, failure: 'unreachable', opened: false, paired: false }, expected: verdict('failed', 'unreachable', true) },
  { name: 'ranked keeps paired closure unreachability', facts: { ranked: true, retryAllowed: false, failure: 'unreachable' }, expected: verdict('failed', 'unreachable', true) },
  { name: 'ranked conversion follows event admission', facts: { ranked: true, retryAllowed: false, eventExpired: true }, expected: verdict('failed', 'ranked') },
  { name: 'ranked conversion removes the queue-full retry veto', facts: { ranked: true, failure: 'queue-full' }, expected: verdict('retry', 'ranked') },
  { name: 'ranked conversion removes the event-error retry veto', facts: { ranked: true, failure: 'event-unavailable', kind: 'event' }, expected: verdict('retry', 'ranked') },
  { name: 'expired event still prevents retry after ranked conversion', facts: { ranked: true, eventExpired: true }, expected: verdict('failed', 'ranked') },
  { name: 'background pairing failures retry silently', facts: { background: true }, expected: verdict('retry', 'no-direct') },
  { name: 'exhausted background failures show a notice', facts: { background: true, canRetry: false }, expected: verdict('background', 'no-direct') },
  { name: 'background queue closure notices nobody', facts: { background: true, failure: 'unreachable', paired: false }, expected: verdict('background', 'nobody') },
  { name: 'unanswered background accepts have distinct text', facts: { background: true, canRetry: false, kind: 'unanswered', failure: 'other' }, expected: verdict('background', 'other', false, 'unanswered') },
  { name: 'unanswered accepts may retry', facts: { background: true, kind: 'unanswered', failure: 'other' }, expected: verdict('retry', 'other', false, 'unanswered') },
  { name: 'event expiry overrides unanswered text', facts: { background: true, kind: 'unanswered', failure: 'other', eventExpired: true }, expected: verdict('background', 'event-expired') },
  { name: 'ranked conversion overrides unanswered text', facts: { background: true, kind: 'unanswered', failure: 'other', ranked: true, retryAllowed: false }, expected: verdict('background', 'ranked') },
  { name: 'background flag alone does not end a room as a background search', facts: { searching: false, background: true }, expected: verdict('failed', 'no-direct') },
];

describe('failureVerdict', () => {
  it.each(cases)('$name', ({ facts, expected }) => {
    const snapshot = Object.freeze({ ...base, ...facts });
    expect(failureVerdict(snapshot)).toEqual(expected);
  });
});

describe('failureOf', () => {
  const normalizations: [unknown, OnlineFailure][] = [
    [new EventConnectError('event-expired'), 'event-expired'],
    [new EventConnectError('event-unavailable'), 'event-unavailable'],
    ...(['not-found', 'full', 'queue-full', 'room-expired'] as const).map((reason): [unknown, OnlineFailure] => [new ConnectError(reason), reason]),
    ...(['timeout', 'ice-failed', 'peer-left'] as const).map((reason): [unknown, OnlineFailure] => [new ConnectError(reason), 'no-direct']),
    ...(['ranked-pass', 'ranked-failed'] as const).map((reason): [unknown, OnlineFailure] => [new ConnectError(reason), 'ranked']),
    [new ConnectError('signaling-closed'), 'unreachable'],
    [new QuickNobody(), 'nobody'], [new RankedFailed(), 'ranked'], [new QuickUnanswered(), 'other'],
    [new HandshakeError('version'), 'version'], [new HandshakeError('closed'), 'closed'],
    [Object.assign(new HandshakeError('invalid'), { reason: 'unexpected-runtime-reason' }), 'other'],
    [new HandshakeError('invalid'), 'other'],
    [new Error('unknown'), 'other'], [null, 'other'], ['timeout', 'other'],
  ];
  it.each(normalizations)('normalizes %s to %s', (error, expected) => {
    expect(failureOf(error)).toBe(expected);
  });
});
