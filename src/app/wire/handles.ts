import type { createSeasons } from '../seasons';
import type { createFxRng } from '../fx-rng';
import type { createIdentity } from '../identity';
import type { createAccountNudge } from '../account-nudge';
import type { createSaveConflictGate } from '../save-conflict-gate';
import type { SaveConflictHandle } from '../../ui/components/save-conflict';
import type { createAdminService } from '../admin-service';
import type { takeAccountLinks } from '../account-service';
import type { createUrlNavigation, NavigationSource } from '../navigation/url-navigation';
import type { createSessionFacade } from '../session-facade';
import type { createDebugSession } from '../debug-session';
import type { createOnlineService } from '../online-service';
import type { createMenuSceneLayout } from '../menu-scene-layout';
import type { createSceneInteraction, createWardrobeCamera } from '../scene-interaction';
import type { createScreenNav, createSetPurist, createTiltDenied, createRerenderVisible } from '../screen-actions';
import type { createScreenRoutes } from '../navigation/screen-routes';
import type { createSetLanguage } from '../language';
import type { createSettingsUi } from '../settings-ui';
import type { createFrame } from '../frame';
import type { createMenu } from '../menu';
import type { bindReplayLinks } from '../replay-links';
import type { late } from '../late';
import type { attachInput } from '../../input';
import type { SessionDeps } from '../../game/session';
import type { EffectSinks } from '../../game/effects-bridge';
import type { ScreenRouter } from '../../ui/router';
import type { ScreenId } from '../../config/screens';
import type { UiContext } from '../../ui/context';
import type { ReplayDoc } from '../../storage/replay-codec';
import type { mountNavigationLeave } from '../../ui/components/navigation-leave';
import type { createMenuBrand } from '../../ui/components/menu-brand';
import type { mountMatchStatus } from '../../ui/components/match-status';
import type { mountAppControls } from '../../ui/components/app-controls';
import type { mountMainMenu } from '../../ui/screens/main-menu';
import type { mountModeSelect } from '../../ui/screens/mode-select';
import type { mountOnlineLobby } from '../../ui/screens/online-lobby';
import type { mountOnlineStatus } from '../../ui/screens/online-status';
import type { mountOnlineEnd } from '../../ui/screens/online-end';
import type { mountOnlineQuickBar } from '../../ui/screens/online-quick-bar';
import type { mountOnlinePause } from '../../ui/screens/online-pause';
import type { mountMatchSetup } from '../../ui/screens/match-setup';
import type { mountTournamentSetup } from '../../ui/screens/tournament-setup';
import type { mountGameOver } from '../../ui/screens/game-over';
import type { mountPause } from '../../ui/screens/pause';
import type { mountOnboarding } from '../../ui/screens/onboarding';
import type { mountProfile } from '../../ui/screens/profile';
import type { mountStats } from '../../ui/screens/stats';
import type { mountCredits } from '../../ui/screens/credits';
import type { mountNotFound } from '../../ui/screens/not-found';
import type { mountNews } from '../../ui/screens/news';
import type { mountInventory } from '../../ui/screens/inventory';
import type { mountShop } from '../../ui/screens/shop';
import type { mountSettings } from '../../ui/screens/settings';
import type { mountAdmin } from '../../ui/screens/admin';
import type { mountReplays } from '../../ui/screens/replays';
import type { mountReplayViewer } from '../../ui/screens/replay-viewer';
import type { mountTournamentOverlay } from '../../ui/screens/tournament-overlay';
import type { mountControlHint } from '../../ui/screens/control-hint';
import type { mountTiltHud } from '../../ui/screens/tilt-hud';

export type AccountLinks = ReturnType<typeof takeAccountLinks>;
export type PendingDestination = { url: string; source: NavigationSource; returnToOrigin?: boolean };
type Slot<T extends object> = ReturnType<typeof late<T>>;

/** Mutable link and navigation state shared by the destination rules and the online actions. */
export interface DestinationState {
  pendingDestination: PendingDestination | null;
  offeredRoom: string | null;
  pendingAdmin: string | null;
  discardRoomOnBack: boolean;
  pendingSharedReplay: ReplayDoc | null;
  resumedSource: NavigationSource | null;
  initialLinks: AccountLinks;
}

/**
 * What the per-area builders of `wire()` hand to each other. A builder assigns its own fields and reads the others
 * only inside callbacks or after the area that owns them ran (the order in `wire()`); an early read fails at startup.
 */
export interface Handles {
  // match
  fxSeed: number;
  fxRng: ReturnType<typeof createFxRng>;
  seasonCalendar: ReturnType<typeof createSeasons>;
  seasons: ReturnType<typeof createSeasons>['current'];
  reducedMotion: () => boolean;
  navigationSlot: Slot<ReturnType<typeof createUrlNavigation>>;
  navigation: ReturnType<typeof createUrlNavigation>;
  session: ReturnType<typeof createSessionFacade>;
  debug: ReturnType<typeof createDebugSession>;
  deps: SessionDeps;
  sinks: EffectSinks;
  // account
  accountLinks: AccountLinks;
  identity: ReturnType<typeof createIdentity>;
  accountNudge: ReturnType<typeof createAccountNudge>;
  saveConflictGate: ReturnType<typeof createSaveConflictGate>;
  saveConflict: SaveConflictHandle;
  adminService: ReturnType<typeof createAdminService>;
  account: { ready: boolean };
  // visits
  visits: { matchStart(mode: string): void; matchEnd(mode: string): void; registered(): void };
  // online
  online: { service: ReturnType<typeof createOnlineService> | null };
  onlineActions: UiContext['actions']['online'];
  // routing and context
  updateSettingsUiSlot: Slot<() => void>;
  menuBrandSlot: Slot<ReturnType<typeof createMenuBrand>>;
  replayLinksSlot: Slot<ReturnType<typeof bindReplayLinks>>;
  router: ScreenRouter;
  menuSceneLayout: ReturnType<typeof createMenuSceneLayout>;
  wardrobe: ReturnType<typeof createWardrobeCamera>;
  scene: ReturnType<typeof createSceneInteraction>;
  screenNav: ReturnType<typeof createScreenNav>;
  setPurist: ReturnType<typeof createSetPurist>;
  screenHandles: Map<ScreenId, { render(): void }>;
  rerenderDevicePanels: ReturnType<typeof createRerenderVisible>;
  rerenderAllVisible: ReturnType<typeof createRerenderVisible>;
  tiltDenied: ReturnType<typeof createTiltDenied>;
  setLanguage: ReturnType<typeof createSetLanguage>;
  replayState: { loading: boolean };
  uiCtx: UiContext;
  // menu screens
  matchStatus: ReturnType<typeof mountMatchStatus>;
  mainMenu: ReturnType<typeof mountMainMenu>;
  modeSelect: ReturnType<typeof mountModeSelect>;
  matchSetup: ReturnType<typeof mountMatchSetup>;
  onlineLobby: ReturnType<typeof mountOnlineLobby>;
  onlineStatus: ReturnType<typeof mountOnlineStatus>;
  tournamentSetup: ReturnType<typeof mountTournamentSetup>;
  pauseMenu: ReturnType<typeof mountPause>;
  // profile screens
  onboarding: ReturnType<typeof mountOnboarding>;
  profileScreen: ReturnType<typeof mountProfile>;
  statsScreen: ReturnType<typeof mountStats>;
  credits: ReturnType<typeof mountCredits>;
  notFound: ReturnType<typeof mountNotFound>;
  news: ReturnType<typeof mountNews>;
  inventory: ReturnType<typeof mountInventory>;
  replays: ReturnType<typeof mountReplays>;
  replayViewer: ReturnType<typeof mountReplayViewer>;
  settingsScreen: ReturnType<typeof mountSettings>;
  adminScreen: ReturnType<typeof mountAdmin>;
  shop: ReturnType<typeof mountShop>;
  openReplay(doc: ReplayDoc): Promise<void>;
  // match screens
  tournamentOverlay: ReturnType<typeof mountTournamentOverlay>;
  controlHint: ReturnType<typeof mountControlHint>;
  tiltHud: ReturnType<typeof mountTiltHud>;
  gameOver: ReturnType<typeof mountGameOver>;
  onlineEnd: ReturnType<typeof mountOnlineEnd>;
  quickBar: ReturnType<typeof mountOnlineQuickBar>;
  onlinePause: ReturnType<typeof mountOnlinePause>;
  appControls: ReturnType<typeof mountAppControls>;
  showControlHint(humans: boolean): void;
  // menu, input, frame
  menu: ReturnType<typeof createMenu>;
  rerenderMenuCards(): void;
  inputApi: ReturnType<typeof attachInput>;
  settingsUi: ReturnType<typeof createSettingsUi>;
  frame: ReturnType<typeof createFrame>;
  // navigation
  routes: ReturnType<typeof createScreenRoutes>;
  dest: DestinationState;
  confirmLeave: ReturnType<typeof mountNavigationLeave>;
  syncRoomAddress(): void;
  closePlayer(): void;
}
