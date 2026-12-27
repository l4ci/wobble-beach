import type { deWatch } from '../de/watch';
import type { Msg } from '../../types';
export const plWatch = {
  'watch.noneText': 'Zacznij własny. Inni będą mogli cię oglądać.',
  'watch.failedText': 'Nie udało się wczytać trwających meczów.',
  'watch.full': 'Pełno',
  'watch.fullText': 'Wszystkie miejsca przy tym meczu są zajęte. Wybierz inny.',
  'watch.open': 'Oglądaj',
  'watch.private': 'Prywatny · znajomy',
  'watch.live': 'Na żywo',
  'watch.connecting': 'Łączenie z meczem …',
  'watch.waiting': 'Czekam na graczy …',
  'watch.ended': 'Mecz zakończony',
  'watch.endedText': 'Mecz zakończył się przed czasem.',
  'watch.rematchText': 'Jeśli zagrają jeszcze raz, też to zobaczysz.',
  'watch.unavailable': 'Już nie na żywo',
  'watch.unavailableText': 'Nie możesz już oglądać tego meczu.',
  'watch.lost': 'Utracono połączenie',
  'watch.lostText': 'Sprawdź połączenie z internetem.',
  'watch.others': 'Inne mecze',
} as const satisfies Record<keyof typeof deWatch, Msg>;
