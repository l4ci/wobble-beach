import { eventAdmits, eventForWeek, isEventPlaylist, sameEventPlaylist, type EventPlaylist, type MatchTicket, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import type { RuleInputs } from '../../config/rules';
import { eventRuleInputs } from '../../config/weekly-event';
import type { OnlineConnOps } from '../../game/online-conn';
import { EventConnectError } from '../../net/connect-error';
import type { OnlineConn } from '../../game/state';
import type { HandshakeGuest, HandshakeHost, HandshakeResult } from '../../net/handshake';
import type { PeerLink } from '../../net/webrtc';
import type { createEventSession, EventAttempt } from './event-session';
import { failureOf } from './failure-verdict';
import type { SignalLifecycle } from './signal-lifecycle';

/** The ended match a rematch follows: its link, and what the next one is played with. */
export interface EndedMatch {
  link: PeerLink;
  /** The rules of an ordinary rematch; one in a weekly event takes the event's own. */
  rules: RuleInputs;
  /** The weekly event of the match; null outside events. */
  event: EventPlaylist | null;
}

/** Both players asked and the handshake is through. The host's `shake` still has to send `start`. */
export type AgreedRematch = { link: PeerLink; result: HandshakeResult } & ({ role: 'host'; shake: HandshakeHost } | { role: 'guest' });

export interface RematchPorts {
  conn: Pick<OnlineConnOps, 'apply'>;
  /** What the player sees of the pair; whether a wish stands is read here. */
  readonly view: Readonly<Pick<OnlineConn, 'policy' | 'role' | 'rematch' | 'error'>>;
  events: Pick<ReturnType<typeof createEventSession>, 'now' | 'current' | 'renewal'>;
  signal(): { session: Pick<SignalLifecycle['session'], 'current' | 'playlist'>; announce(): void };
  /** The ended match lets go of the link: the handshake speaks on it from now on. */
  freeLink(link: PeerLink): void;
  /** Every rematch is a new match on a new ticket (#1329); null when this seat asks for none, and the hello goes out at once. */
  ticket(rules: RuleInputs, event: WeeklyEventDescriptor | undefined): Promise<MatchTicket | null> | null;
  /** Sends the hello. */
  hostShake(link: PeerLink, rules: RuleInputs, ticket: MatchTicket | null, event: WeeklyEventDescriptor | undefined): HandshakeHost;
  /** Answers the host's hello, also one that came before this side asked. */
  guestShake(link: PeerLink, rules: RuleInputs, event: WeeklyEventDescriptor | undefined): HandshakeGuest;
  /** The next match starts, and reports it with `began`. */
  begin(agreed: AgreedRematch): void;
}

/** The rematch of one connect attempt: from this player's wish to the start both agreed on. It ends with its attempt. */
export interface Rematch {
  /**
   * This player wants a rematch, in an event the one they `chose` (default: the event of the match). Nothing while the
   * view shows an earlier wish or its error, or for a kind of match without a rematch. The other side hears it in the
   * handshake: a guest answers the host's hello only once it asked too.
   */
  ask(ended: EndedMatch, chose?: EventPlaylist): void;
  /** A match begins: the handshake is over, and its listener would swallow the hello of the next one. */
  began(): void;
  /** The attempt ends (left, failed, replaced): whatever still comes in for this rematch does nothing. */
  release(): void;
}

/** This player's wish, until it runs out, a match begins or the attempt ends. A failed one stands too: its error still runs out with it. */
interface Wish {
  link: PeerLink;
  shake: HandshakeHost | HandshakeGuest | null;
}

/** `room` is the attempt's event: a rematch in an event renews its room and runs out on its timer. */
export function createRematch(ports: RematchPorts, room: EventAttempt): Rematch {
  const { conn, events, view } = ports;
  let wish: Wish | null = null;
  const release = (): void => { const shake = wish?.shake; wish = null; shake?.close(); };
  const withdraw = (): void => { release(); conn.apply({ type: 'rematchAsked', asked: false }); };
  const fail = (error: unknown): void => { conn.apply({ type: 'rematchFailed', error: failureOf(error) }); };
  /** The one guard of every wait: what comes in late, after the wish it was for, does nothing. */
  const during = <T>(w: Wish, work: Promise<T>, then: (value: T) => void, failed = fail): Promise<void> =>
    work.then(value => { if (wish === w) then(value); }, (error: unknown) => { if (wish === w) failed(error); });
  /** A wait for the server: an error in the steps after it is a failure of the wish too, and the player sees it. */
  const asking = <T>(w: Wish, work: Promise<T>, then: (value: T) => void): void => {
    void during(w, work, then).catch((error: unknown) => { if (wish === w) fail(error); });
  };

  /** An event first: it is still this week's, and the room stands for it. The wish runs out with the event's time for a rematch. */
  function admit(w: Wish, desired: EventPlaylist): void {
    const event = isEventPlaylist(desired) ? eventForWeek(desired.weekId) : null;
    if (!event || !eventAdmits(event, 'rematch', events.now())) { fail(new EventConnectError('event-expired')); return; }
    room.arm(event, 'rematch', () => { if (wish === w) withdraw(); });
    const meetInEvent = (): void => { meet(w, eventRuleInputs(event, 'online'), event); };
    asking(w, events.current(), current => {
      if (!sameEventPlaylist(event, current)) { fail(new EventConnectError('event-expired')); return; }
      const { session, announce } = ports.signal(), socket = session.current();
      if (!socket) { fail(new EventConnectError('event-unavailable')); return; }
      if (sameEventPlaylist(session.playlist ?? room.room, event)) { meetInEvent(); return; }
      announce();
      asking(w, events.renewal(socket, event, view.role === 'host'), renewed => { room.setRoom(renewed); meetInEvent(); });
    });
  }

  /** The handshake. The guest answers the hello only once it asked for the rematch too, so a result means both asked. */
  function meet(w: Wish, rules: RuleInputs, event?: WeeklyEventDescriptor): void {
    const { link } = w;
    if (view.role === 'host') {
      const hello = (ticket: MatchTicket | null): void => {
        const shake = w.shake = ports.hostShake(link, rules, ticket, event);
        void during(w, shake.result, result => { ports.begin({ role: 'host', link, result, shake }); });
      };
      const ticket = ports.ticket(rules, event);
      if (ticket) void during(w, ticket, hello); else hello(null);
      return;
    }
    const shake = w.shake = ports.guestShake(link, rules, event);
    void during(w, shake.preview, () => {});
    void during(w, shake.started, result => { ports.begin({ role: 'guest', link, result }); }, () => {});   // a refusal is told by `preview`
  }

  return {
    ask(ended, chose) {
      if (!view.policy.rematch || view.rematch.mine || view.error) return;
      release();   // after a reload the view takes no wish (its phase is not `found`), so the player can ask again
      const w = wish = { link: ended.link, shake: null };
      conn.apply({ type: 'rematchAsked', asked: true });
      ports.freeLink(ended.link);
      if (ended.event) admit(w, chose ?? ended.event);
      else if (chose) fail(new EventConnectError('event-unavailable'));
      else meet(w, ended.rules);
    },
    began: withdraw,
    release,
  };
}
