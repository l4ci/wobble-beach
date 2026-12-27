import type { Msg } from '../../types';
import type { deBoard } from '../de/board';

/** Texts that only the leaderboard screen shows; they load with it (`lang/board.ts`). */
export const enBoard = {
  'screens.leaderboard.signin': 'Sign in to see the leaderboard.',
  'screens.leaderboard.loading': 'Loading the leaderboard…',
  'screens.leaderboard.error': 'Could not load the leaderboard.',
  'screens.leaderboard.retry': 'Retry',
  'screens.leaderboard.meGuest': 'Sign in and play Ranked to get on the list.',
  'screens.leaderboard.signIn': 'Sign in',
  'screens.leaderboard.empty': 'No one is on the leaderboard yet.',
  'screens.leaderboard.meHidden': 'Your profile is not public. You are not on the list.',
  'screens.leaderboard.meNoEntry': 'You are not on the board yet.',
  'screens.leaderboard.meUnrated': 'No rank yet. Play your first ranked match.',
  'screens.leaderboard.when': 'Ranked, last {days} days',
  'screens.leaderboard.rank': 'Your rank',
  'screens.leaderboard.play': 'Play Ranked',
  'screens.leaderboard.change': 'Change',
  'screens.leaderboard.meIdle': 'No rank: no ranked match for {days} days.',
  'screens.leaderboard.scopes': "Choose a board",
  'screens.leaderboard.modes': 'Choose a mode',
  'screens.leaderboard.rankIn': 'Your {mode} rank',
  'screens.leaderboard.emptyIn': 'No one has a {mode} rank yet. Play the first match!',
  'screens.leaderboard.meUnratedIn': 'No {mode} rank yet. Play your first {mode} match.',
  'screens.leaderboard.scopeGlobal': "Global",
  'screens.leaderboard.continent.EU': "Europe",
  'screens.leaderboard.continent.NA': "North America",
  'screens.leaderboard.continent.SA': "South America",
  'screens.leaderboard.continent.AS': "Asia",
  'screens.leaderboard.continent.OC': "Oceania",
  'screens.leaderboard.continent.AF': "Africa",
} satisfies Record<keyof typeof deBoard, Msg>;
