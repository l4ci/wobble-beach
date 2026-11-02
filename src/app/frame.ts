import { t } from '../i18n';
import type { TextKey } from '../i18n';
import * as G from '../game/session';
import type { AppState } from '../game/state';
import { resetCamera, stepCamera } from '../game/camera';
import type { EffectSinks } from '../game/effects-bridge';
import type { InputApi } from '../input';
import { isNight } from '../data/daytime';
import { visibleFeatures, shownLevels } from '../profile/features';
import { mathRng } from '../sim/rng';
import { updateParticles } from '../fx/particles';
import { updateConfetti } from '../fx/confetti';
import { updateClouds } from '../fx/clouds';
import { updateGimmicks } from '../fx/gimmicks';
import { view, applyCamera } from '../render/view';
import { BALL_STYLES } from '../render/ball-styles';
import { drawFrame, type Scene } from '../render/draw';
import { resolveSkin } from '../render/skins/registry';
import { cameraForScreen } from './camera-policy';
import { CLOUDS, GLITTER, sandTex, nameOf } from './host';

const TICK_MS = 1000 / 60;

export interface FrameDeps {
  app: AppState;
  /** Sichtbarer Screen (oder undefined im Match). */
  visibleScreen(): string | null;
  input: Pick<InputApi, 'poll' | 'sample' | 'look'>;
  sinks: EffectSinks;
  /** Pro Tick: Neigungs-Knöpfe und Hinweis-Variante nachführen. */
  syncTiltUi(): void;
  /** Spielende- und Online-Overlays nachführen. */
  renderGameOver(): void;
  renderOnlineOverlays(): void;
  ctx: CanvasRenderingContext2D;
  now?: () => number;
}

export function createFrame(d: FrameDeps) {
  const { app } = d, S = app.session, { fx, match, hud, fxState } = S;
  const { particles, confetti, puffs, ripples, flagFlapT, gimmicks } = fxState;

  function stepGame(): void {
    if (S.mode === 'online' && S.online.phase === 'playing') { d.input.poll(); d.syncTiltUi(); }
    G.tickGame(app, {
      rng: mathRng, controls: () => { if (S.mode !== 'online') { d.input.poll(); d.syncTiltUi(); } return d.input.sample(); }, sinks: d.sinks,
      updateDecor(tickFrame) {
        updateClouds(CLOUDS, mathRng, view);
        updateGimmicks(fxState, mathRng, { fx, view, night: isNight(S.daytime) });
        updateParticles(fxState);
        updateConfetti(fxState, mathRng, { particlesOn: fx.particles, phase: match.phase, tickFrame, zoomActive: !!hud.zoomFx, view, blobs: match.blobs, faces: S.faces });
      },
    });
  }
  function buildScene(): Scene {
    return {
      view, match: S.mode === 'online' && S.online.phase !== 'ended' && S.online.phase !== 'idle' ? S.online.runner?.preview ?? match : match,
      resultMatch: S.mode === 'online' ? match : undefined, rng: mathRng, fx, daytime: S.daytime, ballStyle: BALL_STYLES[S.ballStyle], look: d.input.look,
      faces: [S.faces[0].kind, S.faces[1].kind], skins: [resolveSkin(S.skins[0]), resolveSkin(S.skins[1])],
      rules: { mode: S.mode, ballR: S.ballR, maxTouches: S.maxTouches, sets: G.effSets(app), twoHumans: G.bothNamed(app), levelName: t(`menu.diff.${S.level}` as TextKey) },
      hud,
      names: [nameOf(0), nameOf(1)], levels: shownLevels(S.playerLevels, visibleFeatures(S)), streak: S.streaks[S.level],
      decor: { particles, confetti, puffs, ripples, flagFlapT, sunFlash: fxState.sunFlash, gimmicks, clouds: CLOUDS, glitter: GLITTER, sandTex },
    };
  }
  return {
    step(): void {
      // Zoom gehört nur der Umkleide (und dem Rück-Tween im Hauptmenü); jede andere Ansicht und das Match sehen Zoom 1.
      // Ungeskalierte Zeit: Turbo/eigene Geschwindigkeit ändern die Tween-Dauer nicht.
      // (Beim Anzeigen einer Ansicht setzt `router.onShow` den Zoom schon vor dem nächsten Draw zurück; das hier fängt hide()/hideAll() ab.)
      const screen = d.visibleScreen();
      if (screen) cameraForScreen(S.camera, screen); else resetCamera(S.camera);
      stepCamera(S.camera, TICK_MS / G.speedFactor(app)); applyCamera(S.camera.cur);
      stepGame();
      d.renderGameOver();
      d.renderOnlineOverlays();
    },
    draw(): void { if (S.mode === 'online') S.online.runner?.recordFrame((d.now ?? (() => performance.now()))()); applyCamera(S.camera.cur); drawFrame(d.ctx, buildScene()); },
  };
}
