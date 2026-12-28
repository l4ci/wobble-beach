import type { deWeeklyEvent } from '../de/weekly-event';
import type { Msg } from '../../types';
export const plWeeklyEvent = {
  'event.standardQuick': "Standardowy szybki mecz",
  'event.playNew': "Zagraj w nowe wydarzenie",
  'event.title': "Wydarzenie tygodnia",
  'event.name.jupiter': "Jowisz", 'event.name.moon': "Księżyc", 'event.name.mini': "Mini",
  'event.name.moon-huge': "Olbrzym na Księżycu", 'event.name.slow-mini': "Mini w zwolnionym tempie", 'event.name.slow-jupiter': "Jowisz w zwolnionym tempie",
  'event.name.heat-up': 'Rozgrzewka', 'event.name.blitz': 'Blitz', 'event.name.giants': 'Olbrzymy', 'event.name.ants': 'Mrówki',
  'event.name.trampoline': 'Trampolina', 'event.name.moon-wall': 'Księżycowy mur', 'event.name.smash-court': 'Kort smeczy', 'event.name.rubber-ball': 'Gumowa piłka',
  'event.remainingDays': "Do końca: {days} {days|dzień|dni|dni} i {hours} {hours|godzina|godziny|godzin}", 'event.remainingHours': "Do końca: {hours} {hours|godzina|godziny|godzin} i {minutes} {minutes|minuta|minuty|minut}", 'event.remainingMinutes': "Do końca: {minutes} {minutes|minuta|minuty|minut}",
  'event.shortDays': '{days}d {hours}h', 'event.shortHours': '{hours}h {minutes}m', 'event.shortMinutes': '{minutes}m',
  'event.bannerDays': '{days} {days|dzień|dni|dni}', 'event.bannerHours': '{hours} godz.', 'event.bannerMinutes': '{minutes} min',
  'event.format': "1 set do 15 · 2 punkty przewagi · maksymalnie 3 odbicia",
  'event.ends': 'Koniec: {date}, {time}',
  'event.difficulty': "Poziom bota", 'event.bot': "Zagraj przeciw botowi", 'event.quick': "Szukaj online", 'event.host': "Utwórz pokój", 'event.retry': "Sprawdź online ponownie",
  'event.offline': "Bot działa też offline. Dostępność online sprawdzamy przy otwarciu.", 'event.probing': "Sprawdzanie dostępności online …", 'event.ready': "Online dostępne. Obowiązują te same stałe zasady.",
  'event.unavailable': "Online niedostępne lub serwer wymaga aktualizacji. Bot nadal jest dostępny.", 'event.changed': "Wydarzenie się zmieniło. Sprawdź aktualne zasady i ponownie potwierdź wybór.",
  "event.catchup": "Pościg: prowadzący biega wolniej",
  "event.formatGolden": "1 set · złoty punkt · najwyżej 3 odbicia",
  "event.speedup": "Szybka wymiana: piłka przyspiesza z każdym odbiciem",
} as const satisfies Record<keyof typeof deWeeklyEvent, Msg>;
