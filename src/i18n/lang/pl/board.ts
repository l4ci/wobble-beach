import type { Msg } from '../../types';
import type { deBoard } from '../de/board';

/** Texts that only the leaderboard screen shows; they load with it (`lang/board.ts`). */
export const plBoard = {
  'screens.leaderboard.signin': 'Zaloguj się, aby zobaczyć ranking.',
  'screens.leaderboard.loading': 'Wczytywanie rankingu…',
  'screens.leaderboard.error': 'Nie udało się wczytać rankingu.',
  'screens.leaderboard.retry': 'Spróbuj ponownie',
  'screens.leaderboard.meGuest': 'Zaloguj się i zagraj Ranked, aby trafić do rankingu.',
  'screens.leaderboard.signIn': 'Zaloguj się',
  'screens.leaderboard.empty': 'W rankingu nie ma jeszcze nikogo.',
  'screens.leaderboard.meHidden': 'Twój profil nie jest publiczny. Nie ma cię w rankingu.',
  'screens.leaderboard.meNoEntry': 'Nie ma cię jeszcze w rankingu.',
  'screens.leaderboard.meUnrated': 'Jeszcze bez miejsca. Zagraj pierwszy mecz rankingowy.',
  'screens.leaderboard.when': 'Ranked, ostatnie {days} dni',
  'screens.leaderboard.rank': 'Twoje miejsce',
  'screens.leaderboard.play': 'Zagraj Ranked',
  'screens.leaderboard.change': 'Zmień',
  'screens.leaderboard.meIdle': 'Brak miejsca: brak meczu rankingowego od {days} dni.',
  'screens.leaderboard.scopes': "Wybierz ranking",
  'screens.leaderboard.modes': 'Wybierz tryb',
  'screens.leaderboard.rankIn': 'Twoje miejsce {mode}',
  'screens.leaderboard.emptyIn': 'Nikt nie ma jeszcze miejsca {mode}. Zagraj pierwszy mecz!',
  'screens.leaderboard.meUnratedIn': 'Jeszcze bez miejsca {mode}. Zagraj pierwszy mecz {mode}.',
  'screens.leaderboard.scopeGlobal': "Świat",
  'screens.leaderboard.continent.EU': "Europa",
  'screens.leaderboard.continent.NA': "Ameryka Północna",
  'screens.leaderboard.continent.SA': "Ameryka Południowa",
  'screens.leaderboard.continent.AS': "Azja",
  'screens.leaderboard.continent.OC': "Oceania",
  'screens.leaderboard.continent.AF': "Afryka",
} satisfies Record<keyof typeof deBoard, Msg>;
