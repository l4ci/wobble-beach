import type { deWeeklyEvent } from '../de/weekly-event';
import type { Msg } from '../../types';
export const enWeeklyEvent = {
  'event.standardQuick': 'Standard quick match',
  'event.playNew': 'Play new event',
  'event.title': 'Weekly Event',
  'event.name.jupiter': 'Jupiter', 'event.name.moon': 'Moon', 'event.name.mini': 'Mini',
  'event.name.moon-huge': 'Huge ball on the Moon', 'event.name.slow-mini': 'Slow-motion Mini', 'event.name.slow-jupiter': 'Slow-motion Jupiter',
  'event.name.heat-up': 'Heat-up', 'event.name.blitz': 'Blitz', 'event.name.giants': 'Giants', 'event.name.ants': 'Ants',
  'event.name.trampoline': 'Trampoline', 'event.name.moon-wall': 'Moon wall', 'event.name.smash-court': 'Smash court', 'event.name.rubber-ball': 'Rubber ball',
  'event.remainingDays': '{days} {days|day|days} and {hours} {hours|hour|hours} left', 'event.remainingHours': '{hours} {hours|hour|hours} and {minutes} {minutes|minute|minutes} left', 'event.remainingMinutes': '{minutes} {minutes|minute|minutes} left',
  'event.shortDays': '{days}d {hours}h', 'event.shortHours': '{hours}h {minutes}m', 'event.shortMinutes': '{minutes}m',
  'event.bannerDays': '{days} {days|day|days}', 'event.bannerHours': '{hours} h', 'event.bannerMinutes': '{minutes} min',
  'event.format': '1 set to 15 · win by 2 · maximum 3 contacts',
  'event.ends': 'Ends {date} at {time}',
  'event.difficulty': 'Bot difficulty', 'event.bot': 'Play against bot', 'event.quick': 'Find online match', 'event.host': 'Create room', 'event.retry': 'Retry online check',
  'event.offline': 'Bot is available offline. Online support is checked when opened.', 'event.probing': 'Checking online availability …', 'event.ready': 'Online available with the same fixed rules.',
  'event.unavailable': 'Online unavailable or server update required. Bot remains available.', 'event.changed': 'The event has changed. Review the current rules and confirm your choice again.',
  "event.catchup": "Catch-up: the leader runs slower",
  "event.formatGolden": "1 set · golden point · maximum 3 contacts",
  "event.speedup": "Speed-up rally: the ball gets faster with each touch",
} as const satisfies Record<keyof typeof deWeeklyEvent, Msg>;
