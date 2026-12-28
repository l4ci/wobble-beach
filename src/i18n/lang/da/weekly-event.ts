import type { deWeeklyEvent } from '../de/weekly-event';
import type { Msg } from '../../types';
export const daWeeklyEvent = {
  'event.standardQuick': "Standard-hurtigkamp",
  'event.playNew': "Spil ny event",
  'event.title': "Ugens event",
  'event.name.jupiter': "Jupiter", 'event.name.moon': "Måne", 'event.name.mini': "Mini",
  'event.name.moon-huge': "Kæmpebold på Månen", 'event.name.slow-mini': "Mini i slowmotion", 'event.name.slow-jupiter': "Jupiter i slowmotion",
  'event.name.heat-up': 'Opvarmning', 'event.name.blitz': 'Blitz', 'event.name.giants': 'Giganter', 'event.name.ants': 'Myrer',
  'event.name.trampoline': 'Trampolin', 'event.name.moon-wall': 'Månemur', 'event.name.smash-court': 'Smash-bane', 'event.name.rubber-ball': 'Gummibold',
  'event.remainingDays': "{days} {days|dag|dage} og {hours} {hours|time|timer} tilbage", 'event.remainingHours': "{hours} {hours|time|timer} og {minutes} {minutes|minut|minutter} tilbage", 'event.remainingMinutes': "{minutes} {minutes|minut|minutter} tilbage",
  'event.shortDays': '{days}d {hours}t', 'event.shortHours': '{hours}t {minutes}m', 'event.shortMinutes': '{minutes}m',
  'event.bannerDays': '{days} {days|dag|dage}', 'event.bannerHours': '{hours} t.', 'event.bannerMinutes': '{minutes} min.',
  'event.format': "1 sæt til 15 · 2 points forskel · højst 3 berøringer",
  'event.ends': 'Slutter {date} kl. {time}',
  'event.difficulty': "Botsværhedsgrad", 'event.bot': "Spil mod bot", 'event.quick': "Find online", 'event.host': "Opret rum", 'event.retry': "Tjek online igen",
  'event.offline': "Bot virker også offline. Online tjekkes, når du åbner siden.", 'event.probing': "Tjekker online-adgang …", 'event.ready': "Online er tilgængelig. Der gælder de samme faste regler.",
  'event.unavailable': "Online er ikke tilgængelig, eller serveren skal opdateres. Bot virker stadig.", 'event.changed': "Eventet er skiftet. Tjek de aktuelle regler, og bekræft dit valg igen.",
  "event.catchup": "Indhentning: den førende løber langsommere",
  "event.formatGolden": "1 sæt · golden point · højst 3 berøringer",
  "event.speedup": "Hurtig rally: bolden bliver hurtigere ved hver berøring",
} as const satisfies Record<keyof typeof deWeeklyEvent, Msg>;
