import { fpsOverlayVisible } from './fps-overlay';
import type { createMenu } from './menu';
import type { mountTournamentSetup } from '../ui/screens/tournament-setup';
import { buildAccount, startAccount } from './wire/account';
import { buildMatch } from './wire/match';
import { buildVisits } from './wire/visits';
import { buildOnline } from './wire/online';
import { buildRouting } from './wire/routing';
import { buildUiContext } from './wire/ui-context';
import { mountMenuScreens, mountProfileScreens, mountMatchScreens } from './wire/screens';
import { buildMenu } from './wire/menu';
import { buildInput } from './wire/input';
import { buildNavigation, bindNavigationEvents, createDestinationState } from './navigation/wire';
import type { Handles } from './wire/handles';

/** Was der Bootstrap vom aufgebauten Spiel braucht. */
export interface Wired {
  step(): void;
  draw(alpha?: number): void;
  menu: ReturnType<typeof createMenu>;
  tournamentSetup: ReturnType<typeof mountTournamentSetup>;
  /** `?room=CODE` in the address, if any: joins that waiting room, after the onboarding when there is no profile yet. */
  openRoomLink(): void;
  startAccount(): Promise<void>;
  refreshAccountViews(): void;
  prepareCollectionReload(): void;
  /** Whether the FPS counter may be painted on the current screen. */
  fpsVisible(): boolean;
}

/**
 * Baut Screens, Input und Spielschleifen-Callbacks zusammen. Nur Konstruktion; Verhalten lebt in den Modulen, die hier verdrahtet werden.
 * Die Bereiche (`wire/`) laufen in der Reihenfolge der alten Einzelfunktion; sie reichen sich ihre Teile über `Handles`.
 */
export function wire(): Wired {
  const h = {} as Handles;
  buildVisits(h);
  buildAccount(h);
  h.dest = createDestinationState(h.accountLinks);
  buildMatch(h);
  buildOnline(h);
  buildRouting(h);
  buildUiContext(h);
  mountMenuScreens(h);
  mountProfileScreens(h);
  mountMatchScreens(h);
  buildMenu(h);
  buildInput(h);
  buildNavigation(h);
  bindNavigationEvents(h);
  return {
    ...h.frame, menu: h.menu, tournamentSetup: h.tournamentSetup,
    openRoomLink: () => { h.navigation.start(); },
    startAccount: () => startAccount(h),
    refreshAccountViews: () => { h.rerenderMenuCards(); h.rerenderAllVisible(); },
    prepareCollectionReload: () => {
      // Explicit collection choices keep their established return home; a deferred link wins.
      const url = new URL(h.dest.pendingDestination?.url ?? location.href);
      if (!h.dest.pendingDestination && h.router.visible() === 'm-profile' && h.profileScreen.tab() === 'account') url.hash = '';
      history.replaceState(history.state, '', url);
    },
    fpsVisible: () => fpsOverlayVisible(h.menu.menuOpen(), h.router.visible()),
  };
}
