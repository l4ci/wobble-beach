import { QUICK_ACCEPT_MS, QUICK_ALTERNATIVES_MS } from '../../config/net';
import { ConnectError } from '../../net/connect-error';
import type { Attempt } from './attempt';

/** The quick-match socket closed while it waited and nobody came. */
export class QuickNobody extends Error {}
/** A Ranked search ended without a match (pass, pairing, handshake or ticket): the player taps again, nothing retries. */
export class RankedFailed extends Error {}
/** The server does not offer Ranked Turbo (#2926): its pass opens the Classic queue, so nothing is searched. */
export class RankedTurboRefused extends Error {}
/** A match found in the background got no "SPIELEN" within `QUICK_ACCEPT_MS`. */
export class QuickUnanswered extends Error {}

/** Quick match: the host starts the match this long after the pair is found, without a kickoff button. */
export const QUICK_START_MS = 1500;
/** Quick match: pairings tried before the last error is shown. */
export const QUICK_TRIES = 3;
/** Quick match: from the open link, the handshake and the auto start have this long; a silent stranger counts as a failed pairing. */
export const QUICK_HANDSHAKE_MS = 15_000;
/** Quick match: after our own yes, the other side may still take its whole `QUICK_ACCEPT_MS` window (it started a little later than ours). */
export const QUICK_WAIT_PEER_MS = QUICK_ACCEPT_MS + QUICK_HANDSHAKE_MS;

/** What the quick-match state needs from the rest of the service. */
export interface QuickPorts<A extends Attempt = Attempt> {
  /** The attempt `a` failed for good (watchdog or unanswered window). */
  fail(a: A, e: unknown): void;
  /** The screens' view of the search (`OnlineMatch.conn`). */
  view: {
    acceptLeft(): number | null;
    setAcceptLeft(seconds: number | null): void;
    setAlternatives(on: boolean): void;
    setBackground(on: boolean): void;
  };
}

/**
 * A quick match looks for its pair until the match begins: a failed pairing starts over instead of ending.
 * Holds the search flag, the tries, both sides' "yes" and the timers (watchdog, accept countdown, alternatives).
 */
export interface QuickMatch<A extends Attempt = Attempt> {
  /** A search is on (until the match begins): a failed pairing starts over instead of ending. */
  readonly searching: boolean;
  readonly tries: number;
  /** This side's player wants the match (foreground: at once; background: pressed SPIELEN). */
  readonly selfAccepted: boolean;
  /** The other side's `accept` is in. */
  readonly peerAccepted: boolean;
  /** Begins a search: no tries yet; the alternatives switch on `QUICK_ALTERNATIVES_MS` after the first click (`alternatives` false: never, as in Ranked). */
  startSearch(alternatives?: boolean): void;
  stopSearch(): void;
  countTry(): void;
  /** A failed pairing may start another try (fewer than `QUICK_TRIES` so far). */
  canRetry(): boolean;
  acceptSelf(): void;
  acceptPeer(): void;
  clearAccepts(): void;
  /** Ends an attempt whose link opened but never became a match, and the accept countdown. */
  clearWatchdog(): void;
  clearAlternatives(): void;
  /** Background search: the player decides on the bar; 15 s without an answer count as a failed pairing. */
  armAccept(a: A): void;
  armWatchdog(a: A, ms?: number): void;
}

export function createQuickMatch<A extends Attempt = Attempt>(p: QuickPorts<A>): QuickMatch<A> {
  let searching = false, tries = 0, selfAccepted = false, peerAccepted = false;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let acceptTimer: ReturnType<typeof setInterval> | undefined;
  let altTimer: ReturnType<typeof setTimeout> | undefined;
  const clearWatchdog = (): void => {
    if (watchdog !== undefined) { clearTimeout(watchdog); watchdog = undefined; }
    if (acceptTimer !== undefined) { clearInterval(acceptTimer); acceptTimer = undefined; }
    p.view.setAcceptLeft(null);
  };
  return {
    get searching() { return searching; },
    get tries() { return tries; },
    get selfAccepted() { return selfAccepted; },
    get peerAccepted() { return peerAccepted; },
    startSearch(alternatives = true) {
      searching = true; tries = 0;
      if (alternatives) altTimer = setTimeout(() => { altTimer = undefined; p.view.setAlternatives(true); }, QUICK_ALTERNATIVES_MS);   // survives a failed try; `clearAlternatives` ends it
    },
    stopSearch() { searching = false; },
    countTry() { tries++; },
    canRetry: () => tries < QUICK_TRIES,
    acceptSelf() { selfAccepted = true; },
    acceptPeer() { peerAccepted = true; },
    clearAccepts() { selfAccepted = false; peerAccepted = false; },
    clearWatchdog,
    clearAlternatives() {
      if (altTimer !== undefined) { clearTimeout(altTimer); altTimer = undefined; }
      p.view.setAlternatives(false); p.view.setBackground(false);
    },
    armAccept(a) {
      clearWatchdog();
      p.view.setAcceptLeft(Math.ceil(QUICK_ACCEPT_MS / 1000));
      acceptTimer = setInterval(() => {
        if (!a.isCurrent()) return;
        p.view.setAcceptLeft(Math.max(0, (p.view.acceptLeft() ?? 0) - 1));
        if (p.view.acceptLeft() === 0) p.fail(a, new QuickUnanswered());
      }, 1000);
    },
    armWatchdog(a, ms = QUICK_HANDSHAKE_MS) {
      clearWatchdog();
      watchdog = setTimeout(() => { watchdog = undefined; p.fail(a, new ConnectError('timeout')); }, ms);
    },
  };
}
