import { createFrame } from '../frame';
import { createSettingsUi } from '../settings-ui';
import { readHudSize } from '../hud-presentation';
import { attachViewport } from '../viewport';
import { attachZoomLock } from '../zoom-lock';
import { sceneryFrom } from '../../fx/scenery-plan';
import { effectiveInputs } from '../../profile/input-selection';
import { inputSelection, secret } from '../profile-service';
import { createInputActions, createResizeHandler, createTiltPermissionHandler, releasePointerLock } from '../screen-actions';
import { attachInput } from '../../input';
import { usesSource } from '../../input/devices';
import { visibleFeatures } from '../../profile/features';
import { createReactionController } from '../reaction-controller';
import { createFxRng } from '../fx-rng';
import { mountReactionWheel } from '../../ui/components/reaction-wheel';
import { resize, view } from '../../render/view';
import { menuBtn, menuEl, localInputCapabilities } from '../../ui/device';
import { app, S, canvas, ctx, devs, match, blobs, isBot, twoHumans, CLOUDS, GLITTER, sandTex } from '../host';
import type { Handles } from './handles';

/** Input, settings UI, the frame loop callbacks and the viewport handler. */
export function buildInput(h: Handles): void {
  const { session } = h;
  const { menu } = h;
  const inputActions = createInputActions({ menu: { menuOpen: () => menu.menuOpen(), menuBack: () => menu.menuBack(), kbRefocus: () => menu.kbRefocus() }, state: () => ({ mode: S.mode, phase: match.phase }), toMainMenu: session.toMainMenu, pauseGame: session.pauseGame });
  const inputEnv = { devs, isBot, twoHumans, localCoop: () => S.mode === '2p', selection: () => effectiveInputs(inputSelection(), localInputCapabilities(), app.ui.tiltDenied) };
  h.inputApi = attachInput({
    env: inputEnv,
    reactionsOn: () => visibleFeatures(S).reactions,
    touchJump: () => S.touchJump,
    touchLayout: () => ({ fixed: S.touchFixed, autoHide: S.touchAutoHide }),
    tiltSensitivity: () => S.tiltSensitivity,
    canvas: canvas(),
    menuOpen: menu.menuOpen,
    tourHidden: () => !menu.tourOpen(),
    phase: () => match.phase,
    mode: () => S.mode,
    blobX: i => blobs[i].x,
    startOrRestart: session.startOrRestart,
    escape: inputActions.escape,
    menuKey: menu.menuKey,
    pauseGame: session.pauseGame,
    autoPause: inputActions.autoPause,
    gamepadActive: a => h.controlHint.setGamepad(a),
    tiltPermission: state => { if (state === 'granted') app.ui.tiltDenied = false; createTiltPermissionHandler(h.tiltDenied)(state); },
    sceneClick: h.scene.sceneClick,
    sceneFxAt: h.scene.sceneFxAt,
    menuSceneClick: h.scene.menuSceneClick,
  });
  h.settingsUi = createSettingsUi({
    app, router: h.router, menu, menuEl, menuButton: menuBtn, settings: h.settingsScreen, mainMenu: h.mainMenu,
    onlineStatus: h.onlineStatus, tournament: h.tournamentOverlay, onlinePause: h.onlinePause, controls: h.appControls, pauseGame: session.pauseGame,
    releaseInputs: () => { releasePointerLock(); h.inputApi.resetAll(); },
  });
  h.updateSettingsUiSlot.bind(h.settingsUi.update);
  h.settingsUi.update();
  const pickRef: { pick: (i: number, slot: number) => void } = { pick: () => {} };
  const wheels = [0, 1].map(i => mountReactionWheel(document.body, slot => pickRef.pick(i, slot))) as [ReturnType<typeof mountReactionWheel>, ReturnType<typeof mountReactionWheel>];
  const reactionUi = createReactionController({
    app, intents: h.inputApi.reactions, wheels, button: document.getElementById('react-btn')!,
    touchSide: () => [0, 1].find(i => usesSource(inputEnv, i, 'touch') || usesSource(inputEnv, i, 'tilt')) ?? -1,
    anchor: side => {
      const rect = canvas().getBoundingClientRect(), b = blobs[side];
      return { x: rect.left + view.ox + b.x * view.s, y: rect.top + view.oy + (b.y - 70) * view.s };
    },
    now: () => performance.now(),
    onSent: () => secret('reactions'),
  });
  pickRef.pick = reactionUi.pick;
  h.frame = createFrameLoop(h, reactionUi);
  attachZoomLock(menuEl, document.querySelector<HTMLMetaElement>('meta[name=viewport]'));
  attachViewport(createResizeHandler({ resizeCanvas: () => { resize(canvas()); h.menuSceneLayout.invalidate(); }, visibleScreen: () => h.router.visible(), reorientWardrobe: h.wardrobe.reorient }));
}

function createFrameLoop(h: Handles, reactionUi: { update(): void }): ReturnType<typeof createFrame> {
  const { menu, inputApi } = h;
  return createFrame({
    scenery: { clouds: CLOUDS, glitter: GLITTER, sandTex },
    seasons: h.seasons, reducedMotion: h.reducedMotion, reactionUi,
    // Bot reactions draw from their own cosmetic stream, never the sim's or the effects'. The debug harness keeps them off so reference scenes stay fixed.
    botReactionRand: h.debug.on ? undefined : (rng => () => rng.next())(createFxRng()),
    hudObstruction: h.appControls.bounds, hudSize: readHudSize,
    fxRng: h.fxRng, scenerySeed: sceneryFrom(h.fxSeed),   // local and tournament matches keep their own scenery, from the random fx seed
    renderMatchStatus: () => h.matchStatus.render(),
    renderReplayViewer: () => { if (!h.replayViewer.el.hidden) h.replayViewer.render(); },
    onboardingColor: () => h.onboarding.previewColor, menuColorPreview: () => h.inventory.previewColor,
    menuBallPreview: () => h.inventory.previewBall, menuBallPlacement: h.menuSceneLayout.ball,
    app, visibleScreen: () => h.router.visible(), input: inputApi, sinks: h.sinks, renderGameOver: () => h.gameOver.render(), renderOnlineOverlays: () => { h.settingsUi.syncLifecycle(); menu.syncButton(); h.onlineEnd.render(); h.onlinePause.render(); h.quickBar.render(); h.settingsUi.update(); }, ctx: ctx(),
    // Pro Tick: Neigungs-Knöpfe und Hinweis-Variante nachführen (idempotent, schreibt nur bei Änderung)
    syncTiltUi() {
      const wanted = inputApi.tilt.wanted();
      h.controlHint.setTilt(wanted);
      h.tiltHud.update(wanted && !menu.menuOpen(), inputApi.tilt.permission() === 'needed');
    },
  });
}
