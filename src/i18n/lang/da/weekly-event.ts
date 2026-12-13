import type { deWeeklyEvent } from '../de/weekly-event';
import type { Msg } from '../../types';
export const daWeeklyEvent = {
  'event.standardQuick': "Standard-hurtigkamp",
  'event.playNew': "Spil ny event",
  'event.title': "Ugens event",
  'event.name.jupiter': "Jupiter", 'event.name.moon': "Måne", 'event.name.mini': "Mini",
  'event.name.moon-huge': "Kæmpebold på Månen", 'event.name.slow-mini': "Mini i slowmotion", 'event.name.slow-jupiter': "Jupiter i slowmotion",
  'event.remainingDays': "{days} {days|dag|dage} og {hours} {hours|time|timer} tilbage", 'event.remainingHours': "{hours} {hours|time|timer} og {minutes} {minutes|minut|minutter} tilbage", 'event.remainingMinutes': "{minutes} {minutes|minut|minutter} tilbage",
  'event.bannerDays': '{days} {days|dag|dage}', 'event.bannerHours': '{hours} t.', 'event.bannerMinutes': '{minutes} min.',
  'event.gravity': "Tyngdekraft: {value}×", 'event.ball': "Boldstørrelse: {value}×", 'event.speed': "Tempo: {value}×",
  'event.net': "Nethøjde: {value}×", 'event.bounce': "Hop: {value}×", 'event.blob': "Wobblestørrelse: {value}×",
  'event.format': "1 sæt til 15 · 2 points forskel · højst 3 berøringer",
  'event.reset': "Skifter mandag kl. 00:00 UTC: {utc} UTC (lokal tid: {local})",
  'event.difficulty': "Botsværhedsgrad", 'event.bot': "Spil mod bot", 'event.quick': "Find online", 'event.host': "Opret rum", 'event.retry': "Tjek online igen",
  'event.offline': "Bot virker også offline. Online tjekkes, når du åbner siden.", 'event.probing': "Tjekker online-adgang …", 'event.ready': "Online er tilgængelig. Der gælder de samme faste regler.",
  'event.unavailable': "Online er ikke tilgængelig, eller serveren skal opdateres. Bot virker stadig.", 'event.changed': "Eventet er skiftet. Tjek de aktuelle regler, og bekræft dit valg igen.",
  "event.time": "Tidsgrænse: {value} s pr. sæt",
  "event.catchup": "Indhentning: den førende løber langsommere",
  "event.formatGolden": "1 sæt · golden point · højst 3 berøringer",
  "event.speedup": "Hurtig rally: bolden bliver hurtigere ved hver berøring",
  "event.jump": "Springkraft: {value}×",
} as const satisfies Record<keyof typeof deWeeklyEvent, Msg>;
