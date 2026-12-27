import type { Msg } from '../../types';
import type { deBoard } from '../de/board';

/** Texts that only the leaderboard screen shows; they load with it (`lang/board.ts`). */
export const itBoard = {
  'screens.leaderboard.signin': 'Accedi per vedere la classifica.',
  'screens.leaderboard.loading': 'Caricamento della classifica…',
  'screens.leaderboard.error': 'Impossibile caricare la classifica.',
  'screens.leaderboard.retry': 'Riprova',
  'screens.leaderboard.meGuest': 'Accedi e gioca Ranked per entrare in classifica.',
  'screens.leaderboard.signIn': 'Accedi',
  'screens.leaderboard.empty': 'Nessuno è ancora in classifica.',
  'screens.leaderboard.meHidden': 'Il tuo profilo non è pubblico. Non sei in classifica.',
  'screens.leaderboard.meNoEntry': 'Non sei ancora in classifica.',
  'screens.leaderboard.meUnrated': 'Ancora nessuna posizione. Gioca la tua prima partita Ranked.',
  'screens.leaderboard.when': 'Ranked, ultimi {days} giorni',
  'screens.leaderboard.rank': 'La tua posizione',
  'screens.leaderboard.play': 'Gioca Ranked',
  'screens.leaderboard.change': 'Cambia',
  'screens.leaderboard.meIdle': 'Nessuna posizione: nessuna partita Ranked da {days} giorni.',
  'screens.leaderboard.scopes': "Scegli la classifica",
  'screens.leaderboard.modes': 'Scegli la modalità',
  'screens.leaderboard.rankIn': 'La tua posizione {mode}',
  'screens.leaderboard.emptyIn': 'Nessuno ha ancora una posizione {mode}. Gioca la prima partita!',
  'screens.leaderboard.meUnratedIn': 'Ancora nessuna posizione {mode}. Gioca la tua prima partita {mode}.',
  'screens.leaderboard.scopeGlobal': "Globale",
  'screens.leaderboard.continent.EU': "Europa",
  'screens.leaderboard.continent.NA': "Nord America",
  'screens.leaderboard.continent.SA': "Sud America",
  'screens.leaderboard.continent.AS': "Asia",
  'screens.leaderboard.continent.OC': "Oceania",
  'screens.leaderboard.continent.AF': "Africa",
} satisfies Record<keyof typeof deBoard, Msg>;
