import type { OnlineFailure } from '../../config/online-view';
import { HandshakeError } from '../../net/handshake';
import { ConnectError, EventConnectError } from '../../net/webrtc';
import { QuickNobody, RankedFailed, RankedTurboRefused } from './quick-match';

/** What the player sees for a way the connection or handshake ended. */
export function failureOf(e: unknown): OnlineFailure {
  if (e instanceof EventConnectError) return e.reason;
  if (e instanceof ConnectError) {
    switch (e.reason) {
      case 'not-found': return 'not-found';
      case 'full': return 'full';
      case 'queue-full': return 'queue-full';
      case 'room-expired': return 'room-expired';
      case 'ranked-pass': case 'ranked-failed': return 'ranked';
      case 'signaling-closed': return 'unreachable';
      default: return 'no-direct';
    }
  }
  if (e instanceof QuickNobody) return 'nobody';
  if (e instanceof RankedFailed) return 'ranked';
  if (e instanceof RankedTurboRefused) return 'ranked-turbo';
  if (e instanceof HandshakeError) return e.reason === 'version' ? 'version' : e.reason === 'closed' ? 'closed' : 'other';
  return 'other';
}

/** Snapshot taken before teardown; the caller evaluates policy, event admission and retry budget. */
export interface FailureFacts {
  readonly failure: OnlineFailure;
  readonly kind: 'connect' | 'event' | 'unanswered' | 'other';
  readonly searching: boolean;
  readonly opened: boolean;
  readonly paired: boolean;
  readonly retryAllowed: boolean;
  readonly ranked: boolean;
  readonly canRetry: boolean;
  readonly eventExpired: boolean;
  readonly background: boolean;
}

export interface FailureVerdict {
  readonly kind: 'retry' | 'background' | 'failed';
  readonly failure: OnlineFailure;
  readonly unreachable: boolean;
  readonly textKind: 'unanswered' | 'failure';
}

/** Decides failure handling without changing the attempt, connection or timers. */
export function failureVerdict(facts: FailureFacts): FailureVerdict {
  let failure = facts.failure, errorKind = facts.kind;
  if (facts.searching && facts.eventExpired) {
    failure = 'event-expired'; errorKind = 'event';
  }
  const closed = failure === 'unreachable', neverOpened = closed && !facts.opened;
  const unreachable = closed && (!facts.searching || facts.paired || neverOpened);
  // Ranked conversion precedes lonely/retry classification, just as replacing the error did.
  if (facts.ranked && !unreachable && failure !== 'ranked-turbo') {
    failure = 'ranked'; errorKind = 'other';
  }
  const textKind = errorKind === 'unanswered' ? 'unanswered' : 'failure';
  if (facts.searching) {
    const lonely = errorKind === 'connect' && failure === 'unreachable' && !facts.paired && !neverOpened;
    const retry = errorKind !== 'event' && !facts.eventExpired && !lonely && !neverOpened
      && facts.retryAllowed && !(errorKind === 'connect' && failure === 'queue-full') && facts.canRetry;
    if (retry) return { kind: 'retry', failure, unreachable, textKind };
    if (lonely) failure = 'nobody';
    if (facts.background) return { kind: 'background', failure, unreachable, textKind };
  }
  return { kind: 'failed', failure, unreachable, textKind };
}
