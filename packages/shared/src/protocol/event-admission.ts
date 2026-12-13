import type { WeeklyEventDescriptor } from '../weekly-event';
import { EVENT_ADMISSION_GRACE_MS } from './signal';

/**
 * The weekly-event window rule, one copy for client and server.
 * Where an online attempt stands when it asks whether a weekly event still admits a match.
 * - `searching`: looking for an opponent, seated alone, or asking the server which event runs.
 * - `paired`: the server has matched this socket with an opponent.
 * - `host-start`: the host decides once whether to send start to its admitted guest.
 * - `rematch`: asking for another match in the event that just ended.
 * The server reads the stage from its room: unpaired is `searching`, a match already started is `rematch`, else a paired room
 * is `paired` (TURN) or `host-start` (start).
 */
export type EventAdmissionStage = 'searching' | 'paired' | 'host-start' | 'rematch';

/**
 * How long past `endsAt` each stage still admits. Only a pair the server matched before the reset gets the grace, so it
 * can finish its handshake and start. A search or a rematch opens no new admission after the reset.
 */
const GRACE_MS: Readonly<Record<EventAdmissionStage, number>> = {
  searching: 0,
  paired: EVENT_ADMISSION_GRACE_MS,
  'host-start': EVENT_ADMISSION_GRACE_MS,
  rematch: 0,
};

/** First moment `stage` no longer admits `event`: the deadline for an expiry timer. */
export function eventAdmissionEndsAt(event: Pick<WeeklyEventDescriptor, 'endsAt'>, stage: EventAdmissionStage): number {
  return event.endsAt + GRACE_MS[stage];
}

/** Whether `event` admits a match at `now` (server time) for an attempt at `stage`. */
export function eventAdmits(event: Pick<WeeklyEventDescriptor, 'startsAt' | 'endsAt'>, stage: EventAdmissionStage, now: number): boolean {
  return now >= event.startsAt && now < eventAdmissionEndsAt(event, stage);
}
