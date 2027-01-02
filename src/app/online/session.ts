import type { MatchTicket, Spectators } from '@wobble/shared/protocol';
import type { RuleInputs } from '../../config/rules';
import type { HandshakeGuest, HandshakeHost, HandshakeResult } from '../../net/handshake';
import type { HelloInbox } from '../../net/hello-inbox';
import type { PeerLink } from '../../net/webrtc';
import { createAttempts, type Attempt, type Attempts } from './attempt';
import type { ConnectAttempt } from './connect-report';
import type { EventAttempt } from './event-session';
import type { Rematch } from './rematch';
import type { RankedWait } from './seat-tickets';
import { createSignalLifecycle, type SignalLifecycle, type SignalLifecyclePorts } from './signal-lifecycle';
import type { LinkState } from './reconnect';

/** What one connect attempt owns; a fresh record is where every reset starts. Reached only through `Attempt.run`. */
export interface OnlineAttemptState {
  event: EventAttempt;
  /** The rematch after a match of this attempt, with its own handshake. */
  rematch: Rematch;
  /** The running handshake of the first match, tagged by role so the host side is reached without a cast. */
  hs: { role: 'host'; shake: HandshakeHost } | { role: 'guest'; shake: HandshakeGuest } | null;
  link: PeerLink | null;
  /** Where the link is: none yet, up, down since its close, or being looked for again. */
  linkState: LinkState;
  /** The guest's tap on the link: a rematch hello that comes before the guest asked for one is kept for its handshake. */
  inbox: HelloInbox | null;
  /** The host's finished handshake, waiting for the start. */
  ready: HandshakeResult | null;
  /** The DTLS fingerprint of the peer the match began with: a reconnect is accepted only from it, never from whoever took the freed seat. */
  pinned: string | null;
  /** This guest attempt came from a room link; set by `join`. */
  viaLink: boolean;
  /** Accepted challenge rules: exact guest expectation and first-link host auto-start only. */
  challengeRules: RuleInputs | null;
  /** Who may watch, as this host chose it when it made the room (#2895); it holds for every match in it. */
  spectators?: Spectators;
  /** The failure report of the connect in progress; null once the match began. */
  report: ConnectAttempt | null;
  /** The server ticket of the next match: the host's issued one, the guest's joined one (#1329). Taken by `begin`. */
  ticket: MatchTicket | null;
  /** Ranked (#1330): the ticket the server sends on the socket for this pairing, and the wait for it. */
  ranked: RankedWait;
}
export type OnlineAttempt = Attempt<OnlineAttemptState>;

/** What a fresh attempt gets from modules that own their part of it. */
export interface FreshParts {
  event: EventAttempt;
  ranked: RankedWait;
  rematch: Rematch;
}

/** The signalling socket's three ports, plus the two the attempt itself needs. */
export interface OnlineSessionPorts extends SignalLifecyclePorts {
  /** The event admission, the ranked wait and the rematch of a fresh attempt. */
  freshParts(): FreshParts;
  /** The link flag of the match: the attempt released its link. */
  setLink(up: boolean): void;
}

/** Who is the current attempt, what an attempt owns, and how it is released together with its signalling socket. */
export interface OnlineSession {
  /** Every reset supersedes the attempt; superseding releases the old attempt's handshake, socket, link and inbox. */
  readonly attempts: Attempts<OnlineAttemptState>;
  readonly signalLife: SignalLifecycle;
}

export function createOnlineSession(ports: OnlineSessionPorts): OnlineSession {
  const signalLife = createSignalLifecycle(ports);
  const attempts = createAttempts<OnlineAttemptState>({
    fresh: () => ({ ...ports.freshParts(), hs: null, link: null, linkState: 'none', inbox: null, ready: null, pinned: null, viaLink: false, challengeRules: null, report: null, ticket: null }),
    release(r) {
      r.event.release();
      r.hs?.shake.close(); r.hs = null;
      r.rematch.release();
      signalLife.leave();
      r.link?.close(); r.link = null; r.linkState = 'none'; ports.setLink(false);
      r.inbox?.dispose(); r.inbox = null;
    },
  });
  return { attempts, signalLife };
}
