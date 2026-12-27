import type { Msg } from '../../types';
import type { deBoard } from '../de/board';

/** Texts that only the leaderboard screen shows; they load with it (`lang/board.ts`). */
export const esBoard = {
  'screens.leaderboard.signin': 'Inicia sesión para ver la clasificación.',
  'screens.leaderboard.loading': 'Cargando la clasificación…',
  'screens.leaderboard.error': 'No se pudo cargar la clasificación.',
  'screens.leaderboard.retry': 'Reintentar',
  'screens.leaderboard.meGuest': 'Inicia sesión y juega Ranked para entrar en la lista.',
  'screens.leaderboard.signIn': 'Iniciar sesión',
  'screens.leaderboard.empty': 'Todavía no hay nadie en la clasificación.',
  'screens.leaderboard.meHidden': 'Tu perfil no es público. No apareces en la lista.',
  'screens.leaderboard.meNoEntry': 'Aún no apareces en la clasificación.',
  'screens.leaderboard.meUnrated': 'Aún sin puesto. Juega tu primer partido Ranked.',
  'screens.leaderboard.when': 'Ranked, últimos {days} días',
  'screens.leaderboard.rank': 'Tu puesto',
  'screens.leaderboard.play': 'Jugar Ranked',
  'screens.leaderboard.change': 'Cambiar',
  'screens.leaderboard.meIdle': 'Sin puesto: ningún partido Ranked en {days} días.',
  'screens.leaderboard.scopes': "Elegir tabla",
  'screens.leaderboard.modes': 'Elegir modo',
  'screens.leaderboard.rankIn': 'Tu puesto {mode}',
  'screens.leaderboard.emptyIn': 'Nadie tiene puesto {mode} todavía. ¡Juega el primer partido!',
  'screens.leaderboard.meUnratedIn': 'Aún sin puesto {mode}. Juega tu primer partido {mode}.',
  'screens.leaderboard.scopeGlobal': "Global",
  'screens.leaderboard.continent.EU': "Europa",
  'screens.leaderboard.continent.NA': "Norteamérica",
  'screens.leaderboard.continent.SA': "Sudamérica",
  'screens.leaderboard.continent.AS': "Asia",
  'screens.leaderboard.continent.OC': "Oceanía",
  'screens.leaderboard.continent.AF': "África",
} satisfies Record<keyof typeof deBoard, Msg>;
