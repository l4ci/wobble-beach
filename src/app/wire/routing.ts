import { createMenuSceneLayout } from '../menu-scene-layout';
import { createSceneInteraction, createWardrobeCamera } from '../scene-interaction';
import { createScreenNav, createSetPurist, createTiltDenied, createRerenderVisible } from '../screen-actions';
import { cameraForScreen } from '../camera-policy';
import { late } from '../late';
import { menuBallVisible } from '../match-phase';
import { saveSettings } from '../persistence';
import { profileAt, secret, refreshProfileButton, rerollRandomPicks } from '../profile-service';
import { app, S, canvas, devs, fx, fxState, match, blobs, gimmicks, CLOUDS } from '../host';
import { assignMenuSkins, assignSkins } from '../../game/skins';
import { visibleFeatures } from '../../profile/features';
import { view } from '../../render/view';
import { ScreenRouter } from '../../ui/router';
import type { ScreenId } from '../../config/screens';
import { $, clearQuickReturn } from '../../ui/dom';
import { toast } from '../../ui/components/toast';
import type { createMenuBrand } from '../../ui/components/menu-brand';
import type { bindReplayLinks } from '../replay-links';
import type { Handles } from './handles';

/** Router, menu scene, screen navigation and the re-render lists. Screens register later (`mountScreens`); every read is lazy. */
export function buildRouting(h: Handles): void {
  // Von onShow gelesen, aber erst später gebaut: ein zu früher Zugriff wirft, statt still nichts zu tun.
  h.updateSettingsUiSlot = late<() => void>('settings UI');
  h.menuBrandSlot = late<ReturnType<typeof createMenuBrand>>('menu brand');
  h.replayLinksSlot = late<ReturnType<typeof bindReplayLinks>>('replay links');
  h.router = new ScreenRouter();
  h.router.onShow = id => onShow(h, id);
  h.menuSceneLayout = createMenuSceneLayout(canvas, () => { if (h.router.visible() === 'm-inventory') h.wardrobe.reorient(); });
  h.wardrobe = createWardrobeCamera({ camera: S.camera, layout: h.menuSceneLayout.wardrobe, blobX: () => blobs[0].x, isPortrait: () => innerHeight > innerWidth, isCompact: () => matchMedia('(max-width:1000px)').matches, reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches });
  h.scene = createSceneInteraction({ view, fx, fxState, rng: h.fxRng, session: S, match, blobs, gimmicks, clouds: CLOUDS, menuOpen: () => h.menu.menuOpen(), secret,
    menuBallAt: () => menuBallVisible(match.phase, h.router.visible()) ? h.menuSceneLayout.ball('m-step1', blobs[0].x) : undefined, rerollPicks: rerollRandomPicks });
  h.screenNav = createScreenNav({ router: h.router, mainMenu: { render: () => h.mainMenu.render() }, shop: { open: () => h.shop.open() }, inventory: { show: () => h.inventory.show() }, replays: { open: () => h.replays.open() }, features: () => visibleFeatures(S), setMenuTitle: t => { $('m-title').textContent = t; } });
  h.setPurist = createSetPurist({
    session: S, menuPhase: () => match.phase === 'menu', saveSettings,
    assignMenuSkins: p => assignMenuSkins(app, p), assignSkins: () => assignSkins(app, profileAt),
    refreshProfileButton, renderMainMenu: () => h.mainMenu.render(),
  });
  /** Alle Ansichten nach ihrer Registrierung (siehe `register` in `buildMenu`); die Re-Render-Listen filtern die Registry und lesen hier. */
  h.screenHandles = new Map<ScreenId, { render(): void }>();
  h.rerenderDevicePanels = createRerenderVisible({ flag: 'deviceBound', router: h.router, handles: h.screenHandles });
  addEventListener('gamepadconnected', h.rerenderDevicePanels);
  addEventListener('gamepaddisconnected', h.rerenderDevicePanels);
  for (const query of ['(any-pointer:fine)', '(any-pointer:coarse)']) {
    matchMedia(query).addEventListener('change', () => { if (S.mode === '2p') h.rerenderDevicePanels(); });
  }
  // Sprachwechsel: jeder sichtbare Screen zeichnet seine datengebauten Texte neu (feste Texte setzt `applyI18n`)
  h.rerenderAllVisible = createRerenderVisible({ flag: 'rerender', router: h.router, handles: h.screenHandles });
  h.tiltDenied = createTiltDenied({
    uiState: app.ui, devs, tourPlayers: () => S.tour.players, profile: () => null, setProfileDevice: () => {},
    demoteOnboardingTilt: () => h.onboarding.demoteTilt(), refreshHelp: () => h.menu.refreshHelp(),
    rerenderVisible: h.rerenderDevicePanels,
    toast: text => toast(text),
  });
}

function onShow(h: Handles, id: ScreenId): void {
  if (h.navigationSlot.bound && id === 'm-step1' && !S.profile) { h.menu.openMenu('start'); return; }
  if (!h.navigation.applying) h.replayLinksSlot.ref.cancel();
  if (id !== 'm-replay-viewer' && S.replayPlayer) { S.replayPlayer.dispose(); S.replayPlayer = null; }
  if (id === 'm-step2') assignSkins(app, profileAt);
  h.menuBrandSlot.ref.show(id);
  cameraForScreen(S.camera, id);
  h.updateSettingsUiSlot.ref();
  h.menu.syncButton();   // the X names what it does on the screen now visible
  h.menu.kbRefocus(id);   // Tab/Enter, switch or screen reader: land on the new screen (no-op after pointer input); focus already on it stays
  h.navigation.schedule();
  clearQuickReturn(id);   // nur replay(el, true) direkt nach show setzt die kurze Rückkehr
}
