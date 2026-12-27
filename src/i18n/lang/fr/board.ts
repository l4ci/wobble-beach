import type { Msg } from '../../types';
import type { deBoard } from '../de/board';

/** Texts that only the leaderboard screen shows; they load with it (`lang/board.ts`). */
export const frBoard = {
  "screens.leaderboard.signin": "Connecte-toi pour voir le classement.",
  "screens.leaderboard.loading": "Chargement du classement…",
  "screens.leaderboard.error": "Impossible de charger le classement.",
  "screens.leaderboard.retry": "Réessayer",
  "screens.leaderboard.meGuest": 'Connecte-toi et joue en Ranked pour entrer au classement.',
  "screens.leaderboard.signIn": "Se connecter",
  "screens.leaderboard.empty": "Personne n'est encore au classement.",
  "screens.leaderboard.meHidden": "Ton profil n'est pas public. Tu n'es pas au classement.",
  "screens.leaderboard.meNoEntry": "Tu n'es pas encore au classement.",
  "screens.leaderboard.meUnrated": 'Pas encore de rang. Joue ton premier match Ranked.',
  "screens.leaderboard.when": 'Ranked, {days} derniers jours',
  "screens.leaderboard.rank": 'Ton rang',
  "screens.leaderboard.play": 'Jouer en Ranked',
  "screens.leaderboard.change": 'Changer',
  "screens.leaderboard.meIdle": 'Pas de rang : aucun match Ranked depuis {days} jours.',
  "screens.leaderboard.scopes": "Choisir le classement",
  "screens.leaderboard.modes": "Choisir le mode",
  "screens.leaderboard.rankIn": "Ton rang {mode}",
  "screens.leaderboard.emptyIn": "Personne n'a encore de rang {mode}. Joue le premier match !",
  "screens.leaderboard.meUnratedIn": "Pas encore de rang {mode}. Joue ton premier match {mode}.",
  "screens.leaderboard.scopeGlobal": "Mondial",
  "screens.leaderboard.continent.EU": "Europe",
  "screens.leaderboard.continent.NA": "Amérique du Nord",
  "screens.leaderboard.continent.SA": "Amérique du Sud",
  "screens.leaderboard.continent.AS": "Asie",
  "screens.leaderboard.continent.OC": "Océanie",
  "screens.leaderboard.continent.AF": "Afrique",
} satisfies Record<keyof typeof deBoard, Msg>;
