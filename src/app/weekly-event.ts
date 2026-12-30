import { eventForWeek, isEventPlaylist, sameEventPlaylist, weeklyEventAt, type EventPlaylist, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import type { OnlineStatusOrigin } from '../ui/screens/online-status';
import { eventRuleInputs } from '../config/weekly-event';
import type { RuleInputs } from '../config/rules';
import type { Session } from '../game/state';
import { botEvent, selectWeeklyEvent } from '../game/weekly-event';
import type { WeeklyEventPorts } from '../ui/contracts/weekly-event';

interface EventActions {
  currentEvent(): Promise<WeeklyEventDescriptor>;
  quick(playlist: EventPlaylist): void;
  host(rules: RuleInputs, playlist: EventPlaylist): void;
}

/** App admission stays separate from captured game rules and from the profile's quest calendar. */
export function createWeeklyEventPorts(d: {
  session: Session;
  now(): number;
  online: EventActions;
  startMatch(): void;
  /** A match in progress closes the bot start and says why (#2407). */
  startClosed?(): boolean;
  /** Why the bot start is closed, or null. */
  botBlocked?(): string | null;
  openEvent(): void;
  /** Opens the status board for an event search; the event dialog stands on the home screen, so both pass `menu` (#1666, #3084). */
  openOnline(from: OnlineStatusOrigin): void;
}) {
  let supported: WeeklyEventDescriptor | null = null;
  function current(event: EventPlaylist): WeeklyEventDescriptor | null {
    const active = weeklyEventAt(d.now());
    if (!sameEventPlaylist(event, active)) { d.openEvent(); return null; }
    return active;
  }
  function onlineEvent(event: WeeklyEventDescriptor): WeeklyEventDescriptor | null {
    const active = current(event);
    if (!active) return null;
    if (!sameEventPlaylist(supported, active)) { d.openEvent(); return null; }
    return active;
  }
  const ports: WeeklyEventPorts = {
    now: d.now,
    ...(d.botBlocked ? { botBlocked: d.botBlocked } : {}),
    async checkOnline() {
      supported = null;
      const reply = await d.online.currentEvent();
      const canonical = isEventPlaylist(reply) ? eventForWeek(reply.weekId) : null;
      if (!canonical) throw new Error('Event server is unavailable');
      supported = canonical;
      return canonical;
    },
    startBot(event, level) {
      if (d.startClosed?.()) return;
      const active = current(event);
      if (!active) return;
      selectWeeklyEvent(d.session, active, level);
      d.startMatch();
    },
    quick(event) {
      const active = onlineEvent(event);
      if (!active) return;
      d.openOnline('menu');
      d.online.quick(active);
    },
    host(event) {
      const active = onlineEvent(event);
      if (!active) return;
      d.openOnline('menu');
      d.online.host(eventRuleInputs(active, 'online'), active);
    },
  };
  return {
    ports,
    admitNewMatch(): boolean {
      const event = botEvent(d.session);
      return event === null || current(event) !== null;
    },
  };
}
