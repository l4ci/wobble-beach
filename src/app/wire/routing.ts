import { arenaArt } from '../arena-load';
import { NET_TOP } from '../../config/constants';
import { menuZoom } from '../../ui/zoom';
import { noteKey } from '../../ui/device';
import { netTop } from '../../config/rules';
import { ruleInputs } from '../../game/session';
import { createMenuSceneLayout } from '../menu-scene-layout';
import { createAttract } from '../attract';
import { mathRng } from '../../sim/rng';
import { HOME_BLOB_X } from '../../game/camera';
import { createHomeCamera, createSceneInteraction, createWardrobeCamera } from '../scene-interaction';
import { createScreenNav, createSetPurist, createTiltDenied, createRerenderVisible } from '../screen-actions';
import { createScreenCamera } from '../camera-policy';
import { late } from '../late';
import { createScreenLeave, type ScreenLeave } from '../navigation/screen-leave';
import { menuBallVisible, shownSet } from '../match-phase';
import { assignMenuSkins, assignSkins } from '../../game/skins';
import { visibleFeatures } from '../../profile/features';
import { view, type View } from '../../render/view';
import { ScreenRouter, createHomeReturn, type HomeReturn } from '../../ui/router';
import { $, clearQuickReturn, replay } from '../../ui/dom';
import { withPanelClose } from '../../ui/panel-close';
import { toast } from '../../ui/components/toast';
import { screenMeta, type ScreenId } from '../../config/screens';
import type { ReplayViewerUi } from '../../ui/contracts/replay';
import type { LiveWatchUi } from '../../ui/contracts/live-watch';
import { createReplayPlayback } from '../replay-playback';
import type { createMenuBrand } from '../../ui/components/menu-brand';
import { skinPartsReady } from '../skin-parts';
import type { bindReplayLinks } from '../replay-links';
import type { MatchGroup } from './match';
import type { MenuGroup } from './menu';
import type { MenuScreens, ProfileScreens } from './screens';
import type { AppCore } from '../core';
import type { EnterableScreen } from '../../ui/screens/types';

type Slot<T extends object> = ReturnType<typeof late<T>>;

export interface RoutingGroup {
  updateSettingsUiSlot: Slot<() => void>;
  /** The frame writes the view it painted the scenery in; taps on the scenery read it. */
  sceneryView: { current?: View };
  menuBrandSlot: Slot<ReturnType<typeof createMenuBrand>>;
  replayLinksSlot: Slot<ReturnType<typeof bindReplayLinks>>;
  router: ScreenRouter;
  menuSceneLayout: ReturnType<typeof createMenuSceneLayout>;
  wardrobe: ReturnType<typeof createWardrobeCamera>;
  homeCamera: ReturnType<typeof createHomeCamera>;
  screenCamera: ReturnType<typeof createScreenCamera>;
  scene: ReturnType<typeof createSceneInteraction>;
  /** The one return to a home screen (#1664); the screens reach it as `UiContext.home`. */
  home: HomeReturn;
  screenNav: ReturnType<typeof createScreenNav>;
  setPurist: ReturnType<typeof createSetPurist>;
  screenHandles: Map<ScreenId, EnterableScreen>;
  rerenderDevicePanels: ReturnType<typeof createRerenderVisible>;
  rerenderAllVisible: ReturnType<typeof createRerenderVisible>;
  tiltDenied: ReturnType<typeof createTiltDenied>;
  /** Attract match behind onboarding (#1240): the frame loop syncs it per tick, `onShow` ends it at once. */
  attract: ReturnType<typeof createAttract>;
  /** What each screen tears down when it stops being visible (#2105); `onShow` and the route intake both run it. */
  screenLeave: ScreenLeave;
  /** The viewer's playback port (bound by the UI context): `close` is the one replay close step, Back or any other leave. */
  replayViewer: ReplayViewerUi;
  /** The viewer's loading flag, shared with the replay screens (`UiContextGroup.replayState`). */
  replayState: { loading: boolean };
}

interface RoutingInputs {
  /** Live matches of others (#2895): what a screen shows of them follows the visible screen. */
  live: LiveWatchUi;
  core: AppCore;
  match: Pick<MatchGroup, 'fxRng' | 'navigationSlot' | 'navigation' | 'deps' | 'reducedMotion'>;
  menu: Pick<MenuGroup, 'menu'>;
  menuScreens: Pick<MenuScreens, 'mainMenu' | 'modeSelect' | 'pauseMenu' | 'onlineLobby'>;
  profileScreens: Pick<ProfileScreens, 'inventory' | 'replays' | 'onboarding' | 'questScreen' | 'ownProfileScreen' | 'profileScreen' | 'settingsScreen'>;
}

/** Router, menu scene, screen navigation and the re-render lists. Screens register later (`mountScreens`); every read is lazy. */
export function buildRouting(h: RoutingInputs): RoutingGroup {
  const { app, S, canvas, devs, fx, fxState, match, blobs, CLOUDS } = h.core.host;
  const { saveSettings } = h.core.persistence;
  const { profileAt, secret, refreshProfileButton, rerollRandomPicks } = h.core.profiles;
  // Read by onShow but built later: an early access throws instead of silently doing nothing.
  // The settings UI is built with the input, which needs the router; `#m-brand` exists only once the main menu mounts;
  // the replay links come from the navigation, built last.
  const updateSettingsUiSlot = late<() => void>('settings UI');
  const menuBrandSlot = late<ReturnType<typeof createMenuBrand>>('menu brand');
  const replayLinksSlot = late<ReturnType<typeof bindReplayLinks>>('replay links');
  // The viewer's playback port reads only the session: built here, so the leave table needs no slot for it.
  const replayState = { loading: false };
  const replayViewer = createReplayPlayback(S, replayState);
  const router = new ScreenRouter();
  const menuSceneLayout = createMenuSceneLayout(canvas, () => {
    // The router retains its selected panel when the menu container closes for a match (#1887).
    if (!h.menu.menu.menuOpen()) return;
    const open = router.visible();
    if (open === 'm-inventory') wardrobe.reorient(); else if (screenCamera.isHome(open, match.phase)) homeCamera.reorient();
  }, () => { const menu = document.getElementById('menu'); return menu ? menuZoom(menu) : 1; });
  const { reducedMotion } = h.match;
  const homeCamera = createHomeCamera({ camera: S.camera, blobX: () => HOME_BLOB_X, layout: menuSceneLayout.home, reducedMotion });
  const screenCamera = createScreenCamera(S.camera, homeCamera);
  const attract = createAttract({ app, deps: () => h.match.deps, rng: mathRng, visibleScreen: () => router.visible(), onboardingView: () => h.profileScreens.onboarding.view, skinPartsReady });
  const screenLeave = createScreenLeave({
    replay: { open: () => !!S.replayPlayer && !S.replayPlayer.live, close: () => replayViewer.close() },
    watch: { open: () => h.live.match !== null, close: () => h.live.close() },
    quests: { hidden: () => h.profileScreens.questScreen.el.hidden, leave: () => h.profileScreens.questScreen.leave() },
    ownProfile: { leave: () => h.profileScreens.ownProfileScreen.leave() },
    profile: { leave: () => h.profileScreens.profileScreen.leave() },
    // Inventory and Settings leave through their own Back: it drops the try-on preview, or returns the Settings transaction.
    inventory: { close: () => $(screenMeta('m-inventory').backButton!).click() },
    settings: { target: () => h.profileScreens.settingsScreen.target(), close: () => $(screenMeta('m-settings').backButton!).click() },
  });
  const callbacks = { ...h, updateSettingsUiSlot, menuBrandSlot, replayLinksSlot, homeCamera, screenCamera, attract, screenLeave };
  router.onShow = id => onShow(callbacks, id);
  router.transition = withPanelClose;
  const wardrobe = createWardrobeCamera({ camera: S.camera, layout: menuSceneLayout.wardrobe, blobX: () => blobs[0].x, isPortrait: () => innerHeight > innerWidth, isCompact: () => matchMedia('(max-width:1000px)').matches, reducedMotion, home: homeCamera.target });
  const shown = () => shownSet(match.phase, router.visible(), screenCamera.isHome(router.visible(), match.phase));
  const sceneryView: RoutingGroup['sceneryView'] = {};
  const scene = createSceneInteraction({ view, fx, fxState,
    arena: () => !S.replayPlayer && S.arena ? arenaArt()?.activeArena(fxState) : undefined, rng: h.match.fxRng, session: S, match, blobs, clouds: CLOUDS, menuOpen: () => h.menu.menu.menuOpen(), secret,
    postVisible: () => shown().net, figuresVisible: () => shown().figures, boundsVisible: () => !S.attract && shown().bounds, sceneryView: () => sceneryView.current,
    netTop: () => match.phase === 'menu' ? NET_TOP : netTop(ruleInputs(S)),
    menuBallAt: () => menuBallVisible(match.phase, router.visible()) ? menuSceneLayout.ball('m-step1', HOME_BLOB_X) : undefined, rerollPicks: rerollRandomPicks });
  const homeScreens = { 'm-step1': () => h.menuScreens.mainMenu, 'm-sub': () => h.menuScreens.modeSelect, 'm-pause': () => h.menuScreens.pauseMenu, 'm-online': () => h.menuScreens.onlineLobby } as const;
  const home = createHomeReturn({
    router, render: id => homeScreens[id]().render(),
    setTitle: text => { $('m-title').textContent = text; }, replay: id => replay($(id), true),
  });
  const screenNav = createScreenNav({ home, inventory: { show: options => h.profileScreens.inventory.show(options) }, replays: { open: on => h.profileScreens.replays.open(on) }, features: () => visibleFeatures(S) });
  const setPurist = createSetPurist({
    session: S, menuPhase: () => match.phase === 'menu', saveSettings,
    assignMenuSkins: p => assignMenuSkins(app, p), assignSkins: () => assignSkins(app, profileAt),
    refreshProfileButton, renderMainMenu: () => h.menuScreens.mainMenu.render(),
  });
  /** All views after their registration (see `register` in `buildMenu`); the re-render lists filter the registry and read here. */
  const screenHandles = new Map<ScreenId, EnterableScreen>();
  const rerenderDevicePanels = createRerenderVisible({ flag: 'deviceBound', router, handles: screenHandles });
  addEventListener('gamepadconnected', rerenderDevicePanels);
  addEventListener('gamepaddisconnected', rerenderDevicePanels);
  // The first key of a phone with a keyboard opens the local modes (#3329). The panels that show the lock are drawn again
  // only after that key has done its work (#3349): Enter clicks on key down, Space after key up.
  const rerenderLockPanels = createRerenderVisible({ flag: 'keyboardBound', router, handles: screenHandles });
  addEventListener('keydown', first => {
    if (!noteKey(first)) return;
    const released = (e: KeyboardEvent): void => {
      if (e.code !== first.code) return;
      removeEventListener('keyup', released, true);
      setTimeout(rerenderLockPanels);
    };
    addEventListener('keyup', released, true);
  }, true);
  for (const query of ['(any-pointer:fine)', '(any-pointer:coarse)', '(any-hover:hover)']) {
    // The home screen and the PLAY panel follow the device lock (#3329); the other panels only matter for 1v1.
    matchMedia(query).addEventListener('change', () => { if (S.mode === '2p' || S.lastPlayedMode === '2p' || router.isVisible('m-sub') || router.isVisible('m-step1')) rerenderDevicePanels(); });
  }
  // Language change: every visible screen redraws its data-built texts (`applyI18n` sets the fixed texts)
  const rerenderAllVisible = createRerenderVisible({ flag: 'rerender', router, handles: screenHandles });
  const tiltDenied = createTiltDenied({
    uiState: app.ui, devs, tourPlayers: () => S.tour.players,
    refreshHelp: () => h.menu.menu.refreshHelp(),
    rerenderVisible: rerenderDevicePanels,
    toast: text => toast(text),
  });
  return { updateSettingsUiSlot, menuBrandSlot, replayLinksSlot, replayViewer, replayState, router, menuSceneLayout, wardrobe, homeCamera, screenCamera, scene, sceneryView, home, screenNav, setPurist, screenHandles, rerenderDevicePanels, rerenderAllVisible, tiltDenied, attract, screenLeave };
}

function onShow(h: RoutingInputs & Pick<RoutingGroup, 'updateSettingsUiSlot' | 'menuBrandSlot' | 'replayLinksSlot' | 'homeCamera' | 'screenCamera' | 'attract' | 'screenLeave'>, id: ScreenId): void {
  const { S } = h.core.host;
  h.attract.leave();   // before any skin or mode work for the new screen: the attract match borrows mode and blobs
  h.screenLeave.show(id);   // direct match-driven changes leave screens too; route intake runs the same table first
  if (h.match.navigationSlot.bound && id === 'm-step1' && !S.profile) { h.menu.menu.openMenu('start'); return; }
  if (!h.match.navigation.applying) h.replayLinksSlot.ref.cancel();
  // Purist hides Watch (#3081), so its main menu needs no number of running matches.
  h.live.want(id === 'm-replays' ? 'list' : (id === 'm-step1' || id === 'm-sub') && visibleFeatures(S).replays ? 'home' : null);
  if (id !== 'm-replays' && id !== 'm-replay-viewer' && id !== 'm-watch-view') h.profileScreens.replays.forget();
  h.menuBrandSlot.ref.show(id);
  h.screenCamera.sync(id, S.match.phase);
  h.updateSettingsUiSlot.ref();
  h.menu.menu.syncButton();   // the X names what it does on the screen now visible
  h.menu.menu.kbRefocus(id, true);   // Tab/Enter, switch or screen reader: land on the new screen (no-op after pointer input); focus already on it stays
  h.match.navigation.schedule();
  clearQuickReturn(id);   // only replay(el, true) right after show sets the quick return
}
