import type { PreparedScreenHandle, ScreenHandle } from '../screens/types';
import type { TournamentSetupHandle } from '../screens/tournament-setup';
import type { OnlineStatusHandle } from '../screens/online-status';

/** Lazy handles of mounted screens; callbacks access them after all screens have mounted. */
export interface ScreenRegistry {
  readonly onboarding: ScreenHandle;
  readonly mainMenu: ScreenHandle;
  readonly matchSetup: PreparedScreenHandle;
  readonly tournamentSetup: TournamentSetupHandle;
  readonly gameOver: ScreenHandle;
  readonly modeSelect: ScreenHandle;
  readonly onlineLobby: ScreenHandle;
  readonly onlineStatus: OnlineStatusHandle;
}
