import type { deWeeklyEvent } from '../de/weekly-event';
export const itWeeklyEvent = {
  'event.standardQuick': 'Partita rapida standard',
  'event.playNew': 'Gioca al nuovo evento',
  'event.title': 'Evento settimanale',
  'event.name.jupiter': 'Giove', 'event.name.moon': 'Luna', 'event.name.mini': 'Mini',
  'event.name.moon-huge': 'Palla gigante sulla Luna', 'event.name.slow-mini': 'Mini al rallentatore', 'event.name.slow-jupiter': 'Giove al rallentatore',
  'event.remainingDays': 'Ancora {days} {days|giorno|giorni} e {hours} {hours|ora|ore}',
  'event.remainingHours': 'Ancora {hours} {hours|ora|ore} e {minutes} {minutes|minuto|minuti}',
  'event.remainingMinutes': 'Ancora {minutes} {minutes|minuto|minuti}',
  'event.gravity': 'Gravità: {value}×', 'event.ball': 'Dimensione palla: {value}×', 'event.speed': 'Velocità: {value}×',
  'event.format': '1 set a 15 · 2 punti di vantaggio · massimo 3 tocchi',
  'event.reset': 'Cambio lunedì 00:00 UTC: {utc} UTC (ora locale: {local})',
  'event.difficulty': 'Difficoltà bot', 'event.bot': 'Gioca contro un bot', 'event.quick': 'Cerca online', 'event.host': 'Crea stanza', 'event.retry': 'Ricontrolla online',
  'event.offline': 'Puoi sfidare il bot anche offline. La disponibilità online viene verificata all’apertura.',
  'event.probing': 'Verifica disponibilità online …', 'event.ready': 'Online disponibile con le stesse regole fisse.',
  'event.unavailable': 'Online non disponibile o server da aggiornare. Il bot resta disponibile.',
  'event.changed': 'L’evento è cambiato. Controlla le regole attuali e conferma di nuovo la tua scelta.',
} as const satisfies Record<keyof typeof deWeeklyEvent, string>;
