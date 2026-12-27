import type { Msg } from '../../types';
import type { deBoard } from '../de/board';

/** Texts that only the leaderboard screen shows; they load with it (`lang/board.ts`). */
export const daBoard = {
  'screens.leaderboard.signin': 'Log ind for at se ranglisten.',
  'screens.leaderboard.loading': 'Indlæser ranglisten…',
  'screens.leaderboard.error': 'Ranglisten kunne ikke indlæses.',
  'screens.leaderboard.retry': 'Prøv igen',
  'screens.leaderboard.meGuest': 'Log ind og spil Ranked for at komme på listen.',
  'screens.leaderboard.signIn': 'Log ind',
  'screens.leaderboard.empty': 'Der er endnu ingen på ranglisten.',
  'screens.leaderboard.meHidden': 'Din profil er ikke offentlig. Du er ikke på listen.',
  'screens.leaderboard.meNoEntry': 'Du er ikke på ranglisten endnu.',
  'screens.leaderboard.meUnrated': 'Ingen placering endnu. Spil din første rangerede kamp.',
  'screens.leaderboard.when': 'Ranked, seneste {days} dage',
  'screens.leaderboard.rank': 'Din placering',
  'screens.leaderboard.play': 'Spil Ranked',
  'screens.leaderboard.change': 'Skift',
  'screens.leaderboard.meIdle': 'Ingen placering: ingen rangeret kamp i {days} dage.',
  'screens.leaderboard.scopes': "Vælg rangliste",
  'screens.leaderboard.modes': 'Vælg tilstand',
  'screens.leaderboard.rankIn': 'Din {mode}-placering',
  'screens.leaderboard.emptyIn': 'Ingen har en {mode}-placering endnu. Spil den første kamp!',
  'screens.leaderboard.meUnratedIn': 'Ingen {mode}-placering endnu. Spil din første {mode}-kamp.',
  'screens.leaderboard.scopeGlobal': "Global",
  'screens.leaderboard.continent.EU': "Europa",
  'screens.leaderboard.continent.NA': "Nordamerika",
  'screens.leaderboard.continent.SA': "Sydamerika",
  'screens.leaderboard.continent.AS': "Asien",
  'screens.leaderboard.continent.OC': "Oceanien",
  'screens.leaderboard.continent.AF': "Afrika",
} satisfies Record<keyof typeof deBoard, Msg>;
