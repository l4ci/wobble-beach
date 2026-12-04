import { NET_TOP } from '../../config/constants';
import { netTop } from '../../config/rules';
import { ruleInputs } from '../../game/session';
import { createMenuSceneLayout } from '../menu-scene-layout';
import { createAttract } from '../attract';
import { mathRng } from '../../sim/rng';
import { HOME_BLOB_X } from '../../game/camera';
import { createHomeCamera, createSceneInteraction, createWardrobeCamera } from '../scene-interaction';
import { createScreenNav, createSetPurist, createTiltDenied, createRerenderVisible } from '../screen-actions';
import { cameraForScreen } from '../camera-policy';
import { late } from '../late';
import { menuBallVisible } from '../match-phase';
import { assignMenuSkins, assignSkins } from '../../game/skins';
import { visibleFeatures } from '../../profile/features';
import { view } from '../../render/view';
import { ScreenRouter, createHomeReturn, type HomeReturn } from '../../ui/router';
import { $, clearQuickReturn, replay } from '../../ui/dom';
import { withPanelClose } from '../../ui/panel-close';
import { toast } from '../../ui/components/toast';
import type { ScreenId } from '../../config/screens';
import type { createMenuBrand } from '../../ui/components/menu-brand';
import type { bindReplayLinks } from '../replay-links';
import type { MatchGroup } from './match';
import type { MenuGroup } from './menu';
import type { MenuScreens, ProfileScreens } from './screens';
import type { AppCore } from '../core';

type Slot<T extends object> = ReturnType<typeof late<T>>;

export interface RoutingGroup {
  updateSettingsUiSlot: Slot<() => void>;
  menuBrandSlot: Slot<ReturnType<typeof createMenuBrand>>;
  replayLinksSlot: Slot<ReturnType<typeof bindReplayLinks>>;
  router: ScreenRouter;
  menuSceneLayout: ReturnType<typeof createMenuSceneLayout>;
  wardrobe: ReturnType<typeof createWardrobeCamera>;
  homeCamera: ReturnType<typeof createHomeCamera>;
  scene: ReturnType<typeof createSceneInteraction>;
  /** The one return to a home screen (#1664); the screens reach it as `UiContext.home`. */
  home: HomeReturn;
  screenNav: ReturnType<typeof createScreenNav>;
  setPurist: ReturnType<typeof createSetPurist>;
  screenHandles: Map<ScreenId, { render(): void }>;
  rerenderDevicePanels: ReturnType<typeof createRerenderVisible>;
  rerenderAllVisible: ReturnType<typeof createRerenderVisible>;
  tiltDenied: ReturnType<typeof createTiltDenied>;
  /** Attract match behind onboarding (#1240): the frame loop syncs it per tick, `onShow` ends it at once. */
  attract: ReturnType<typeof createAttract>;
}

interface RoutingInputs {
  core: AppCore;
  match: Pick<MatchGroup, 'fxRng' | 'navigationSlot' | 'navigation' | 'deps'>;
  menu: Pick<MenuGroup, 'menu'>;
  menuScreens: Pick<MenuScreens, 'mainMenu' | 'modeSelect' | 'pauseMenu' | 'onlineLobby'>;
  profileScreens: Pick<ProfileScreens, 'shop' | 'inventory' | 'replays' | 'onboarding' | 'questScreen'>;
}

/** Router, menu scene, screen navigation and the re-render lists. Screens register later (`mountScreens`); every read is lazy. */
export function buildRouting(h: RoutingInputs): RoutingGroup {
  const { app, S, canvas, devs, fx, fxState, match, blobs, gimmicks, CLOUDS } = h.core.host;
  const { saveSettings } = h.core.persistence;
  const { profileAt, secret, refreshProfileButton, rerollRandomPicks } = h.core.profiles;
  // Von onShow gelesen, aber erst später gebaut: ein zu früher Zugriff wirft, statt still nichts zu tun.
  const updateSettingsUiSlot = late<() => void>('settings UI');
  const menuBrandSlot = late<ReturnType<typeof createMenuBrand>>('menu brand');
  const replayLinksSlot = late<ReturnType<typeof bindReplayLinks>>('replay links');
  const router = new ScreenRouter();
  const menuSceneLayout = createMenuSceneLayout(canvas, () => {
    // The router retains its selected panel when the menu container closes for a match (#1887).
    if (!h.menu.menu.menuOpen()) return;
    const open = router.visible();
    if (open === 'm-inventory') wardrobe.reorient(); else if (open === 'm-step1') homeCamera.reorient();
  });
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const homeCamera = createHomeCamera({ camera: S.camera, blobX: () => HOME_BLOB_X, layout: menuSceneLayout.home, reducedMotion });
  const attract = createAttract({ app, deps: () => h.match.deps, rng: mathRng, visibleScreen: () => router.visible(), onboardingView: () => h.profileScreens.onboarding.view });
  const callbacks = { ...h, updateSettingsUiSlot, menuBrandSlot, replayLinksSlot, homeCamera, attract };
  router.onShow = id => onShow(callbacks, id);
  router.transition = withPanelClose;
  const wardrobe = createWardrobeCamera({ camera: S.camera, layout: menuSceneLayout.wardrobe, blobX: () => blobs[0].x, isPortrait: () => innerHeight > innerWidth, isCompact: () => matchMedia('(max-width:1000px)').matches, reducedMotion, home: homeCamera.target });
  const scene = createSceneInteraction({ view, fx, fxState, rng: h.match.fxRng, session: S, match, blobs, gimmicks, clouds: CLOUDS, menuOpen: () => h.menu.menu.menuOpen(), secret,
    postVisible: () => !(match.phase === 'menu' && router.visible() === 'm-step1'),
    netTop: () => match.phase === 'menu' ? NET_TOP : netTop(ruleInputs(S)),
    menuBallAt: () => menuBallVisible(match.phase, router.visible()) ? menuSceneLayout.ball('m-step1', HOME_BLOB_X) : undefined, rerollPicks: rerollRandomPicks });
  const homeScreens = { 'm-step1': () => h.menuScreens.mainMenu, 'm-sub': () => h.menuScreens.modeSelect, 'm-pause': () => h.menuScreens.pauseMenu, 'm-online': () => h.menuScreens.onlineLobby } as const;
  const home = createHomeReturn({
    router, render: id => homeScreens[id]().render(),
    setTitle: text => { $('m-title').textContent = text; }, replay: id => replay($(id), true),
  });
  const screenNav = createScreenNav({ home, shop: { open: () => h.profileScreens.shop.open() }, inventory: { show: () => h.profileScreens.inventory.show() }, replays: { open: () => h.profileScreens.replays.open() }, features: () => visibleFeatures(S) });
  const setPurist = createSetPurist({
    session: S, menuPhase: () => match.phase === 'menu', saveSettings,
    assignMenuSkins: p => assignMenuSkins(app, p), assignSkins: () => assignSkins(app, profileAt),
    refreshProfileButton, renderMainMenu: () => h.menuScreens.mainMenu.render(),
  });
  /** Alle Ansichten nach ihrer Registrierung (siehe `register` in `buildMenu`); die Re-Render-Listen filtern die Registry und lesen hier. */
  const screenHandles = new Map<ScreenId, { render(): void }>();
  const rerenderDevicePanels = createRerenderVisible({ flag: 'deviceBound', router, handles: screenHandles });
  addEventListener('gamepadconnected', rerenderDevicePanels);
  addEventListener('gamepaddisconnected', rerenderDevicePanels);
  for (const query of ['(any-pointer:fine)', '(any-pointer:coarse)']) {
    matchMedia(query).addEventListener('change', () => { if (S.mode === '2p') rerenderDevicePanels(); });
  }
  // Sprachwechsel: jeder sichtbare Screen zeichnet seine datengebauten Texte neu (feste Texte setzt `applyI18n`)
  const rerenderAllVisible = createRerenderVisible({ flag: 'rerender', router, handles: screenHandles });
  const tiltDenied = createTiltDenied({
    uiState: app.ui, devs, tourPlayers: () => S.tour.players, profile: () => null, setProfileDevice: () => {},
    demoteOnboardingTilt: () => h.profileScreens.onboarding.demoteTilt(), refreshHelp: () => h.menu.menu.refreshHelp(),
    rerenderVisible: rerenderDevicePanels,
    toast: text => toast(text),
  });
  return { updateSettingsUiSlot, menuBrandSlot, replayLinksSlot, router, menuSceneLayout, wardrobe, homeCamera, scene, home, screenNav, setPurist, screenHandles, rerenderDevicePanels, rerenderAllVisible, tiltDenied, attract };
}

function onShow(h: RoutingInputs & Pick<RoutingGroup, 'updateSettingsUiSlot' | 'menuBrandSlot' | 'replayLinksSlot' | 'homeCamera' | 'attract'>, id: ScreenId): void {
  const { app, S } = h.core.host;
  const { profileAt } = h.core.profiles;
  h.attract.leave();   // before any skin or mode work for the new screen: the attract match borrows mode and blobs
  // Direct match-driven screen changes also leave the card; route intake has the same idempotent cleanup.
  if (id !== 'm-quests-screen' && h.profileScreens.questScreen.el.hidden) h.profileScreens.questScreen.leave();
  if (h.match.navigationSlot.bound && id === 'm-step1' && !S.profile) { h.menu.menu.openMenu('start'); return; }
  if (!h.match.navigation.applying) h.replayLinksSlot.ref.cancel();
  if (id !== 'm-replay-viewer' && S.replayPlayer) { S.replayPlayer.dispose(); S.replayPlayer = null; }
  if (id === 'm-step2') assignSkins(app, profileAt);
  h.menuBrandSlot.ref.show(id);
  cameraForScreen(S.camera, id);
  if (id === 'm-step1') h.homeCamera.focus();   // the large wobble of the Lobby home (#1126)
  h.updateSettingsUiSlot.ref();
  h.menu.menu.syncButton();   // the X names what it does on the screen now visible
  h.menu.menu.kbRefocus(id);   // Tab/Enter, switch or screen reader: land on the new screen (no-op after pointer input); focus already on it stays
  h.match.navigation.schedule();
  clearQuickReturn(id);   // nur replay(el, true) direkt nach show setzt die kurze Rückkehr
}
