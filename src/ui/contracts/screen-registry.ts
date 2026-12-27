import type { PreparedScreenHandle, ScreenHandle } from '../screens/types';
import type { TournamentSetupHandle } from '../screens/tournament-setup';
import type { OnlineStatusHandle } from '../screens/online-status';

/** Lazy handles of mounted screens; callbacks access them after all screens have mounted. */
export interface ScreenRegistry {
  readonly onboarding: ScreenHandle;
  readonly mainMenu: ScreenHandle;
  readonly matchSetup: PreparedScreenHandle;
  /** Runs `then` once the match setup card is there (#2951); the view on show stays until then. Absent: it is there. */
  whenMatchSetup?(then: () => void): void;
  /** The same for the tournament: its setup and its bracket load together (#2980). */
  whenTournament?(then: () => void): void;
  readonly tournamentSetup: TournamentSetupHandle;
  readonly modeSelect: ScreenHandle;
  readonly onlineLobby: ScreenHandle;
  readonly onlineStatus: OnlineStatusHandle;
}
