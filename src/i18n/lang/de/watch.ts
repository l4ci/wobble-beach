import type { Msg } from '../../types';
export const deWatch = {
  'watch.noneText': 'Starte selbst eins. Andere können dann bei dir zusehen.',
  'watch.failedText': 'Die laufenden Matches lassen sich gerade nicht laden.',
  'watch.full': 'Voll',
  'watch.fullText': 'Bei diesem Match sind alle Plätze belegt. Such dir ein anderes aus.',
  'watch.open': 'Ansehen',
  'watch.live': 'Live',
  'watch.connecting': 'Verbinde mit dem Match …',
  'watch.waiting': 'Warte auf die Spieler …',
  'watch.ended': 'Match beendet',
  'watch.endedText': 'Das Match endete vorzeitig.',
  'watch.rematchText': 'Spielen die beiden noch einmal, siehst du auch das.',
  'watch.unavailable': 'Nicht mehr live',
  'watch.unavailableText': 'Dieses Match kannst du nicht mehr ansehen.',
  'watch.lost': 'Verbindung verloren',
  'watch.lostText': 'Prüfe deine Internetverbindung.',
  'watch.others': 'Andere Matches',
} as const satisfies Record<string, Msg>;
