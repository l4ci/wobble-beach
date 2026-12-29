import { teamMatch } from '../game/team-match';
import { arenaArt, homeArenaHeld, menuSceneChanged } from './arena-load';
import { arenaOf, fixedDaytime, type Arena } from '../config/arenas';
import { createImpactMotion } from '../fx/impact-motion';
import { effectiveBotLevel } from '../game/weekly-event';
import { BALL_R0, GROUND, W } from '../config/constants';
import { defaultSkinRef } from '../config/skin';
import { TEAM_W } from '../config/tower';
import { screenMeta, type ScreenId } from '../config/screens';
import { shownSet } from './match-phase';
import { restingMenuBall, type MenuBallPlacement } from '../render/menu-ball';
import { equippedBall, legacyReplayBall, type BallId } from '../data/balls';
import { configFromRules } from '../sim/replay';
import { sizeOf } from '../sim/side';
import { runConfig } from '../config/run-bonuses';
import { blobK, netTop, ruleFlags } from '../config/rules';
import { t } from '../i18n';
import { diffKey } from '../ui/text-keys';
import * as G from '../game/session';
import type { OpenMatchSink } from '../game/open-match';
import { isLive } from '../game/match-rules';
import type { AppState } from '../game/state';
import { cameraTransform, HOME_BLOB_X, stepCamera, type Camera } from '../game/camera';
import type { EffectSinks } from '../game/effects-bridge';
import type { InputApi } from '../input';
import { isNight } from '../data/daytime';
import type { SeasonId } from '../data/seasons';
import { runningWeek } from '../data/theme-weeks';
import { COLORS, type ColorName } from '../data/colors';
import { visibleFeatures, shownDaytime, shownFx } from '../profile/features';
import { mathRng, type Rng } from '../sim/rng';
import { createFxRng } from './fx-rng';
import { updateParticles } from '../fx/particles';
import { updateConfetti } from '../fx/confetti';
import { updateClouds } from '../fx/clouds';
import { updateGimmicks } from '../fx/gimmicks';
import { restartScenery, sceneryFrom } from '../fx/scenery-plan';
import { view, applyCamera, hudView, setCourtZoom, type CameraView, type View } from '../render/view';
import { newMatchState } from '../sim/match';
import { BALL_STYLES } from '../render/ball-styles';
import { drawFrame, type Scene } from '../render/draw';
import type { GameView } from './game-view-load';
import { requestParticipantMarks } from '../render/participant-marks';
import type { HudSize } from '../render/hud-layout';
import { createInterpolator } from '../render/interpolate';
import { isMatchPresent } from '../sim/phase-class';
import { holdSwing, kickSwing, newSwing, resetSwing, stepSwing, swingAt, swingTick } from '../render/skins/swing-spring';
import { createDecorInterpolator, createTickBlend } from '../render/interpolate-decor';
import { smoothTrail, trailTarget } from '../render/trail';
import type { MatchState } from '../sim/types';
import { drawableSkin } from './skin-parts';
import { createScreenCamera } from './camera-policy';
import { createBallServerTracker } from './ball-server';
import { createBotReactions } from '../game/bot-reactions';
import type { Side } from '../sim/types';
import type { ExtraMatch } from '../config/arena-extras';
import type { FxFlags } from '../config/types';

const TICK_MS = 1000 / 60;

export interface FrameDeps {
  app: AppState;
  /** Existing render assets; clouds are advanced in place by this frame. */
  scenery: Pick<Scene['decor'], 'clouds' | 'glitter' | 'sandTex'>;
  /** Local simulation source; production retains the existing match RNG. */
  rng?: Rng;
  /** Shared runtime cosmetic source, independent of simulation and initialization fixtures. */
  fxRng?: Rng;
  /** Scenery seed of local and tournament matches; an online match uses the one derived from its match seed. */
  scenerySeed?: number;
  /** Device-local cosmetic calendar, supplied only by the app boundary. */
  seasons?(): readonly SeasonId[];
  reducedMotion?(): boolean;
  /** Visible screen (or undefined in a match). */
  visibleScreen(): ScreenId | null;
  /** The routing camera policy also selects the scene behind home-backed cards. */
  screenCamera?: ReturnType<typeof createScreenCamera>;
  /** The home camera's target and its canvas size: every menu scene paints the beach at that size, whatever its own camera does. */
  homeView?(): { width: number; height: number; camera: Camera };
  /** Written with every frame: the view it painted the scenery in, when the camera of the screen shows another one. Taps read it. */
  sceneryView?: { current?: View };
  /** Locked wardrobe colour tried on the menu figure; render-only, read while the wardrobe is visible. */
  menuColorPreview?(): ColorName | null;
  menuBallPreview?(): BallId | null;
  menuBallPlacement?(screen: ScreenId, blobX: number): MenuBallPlacement;
  input: Pick<InputApi, 'poll' | 'sample' | 'look'>;
  sinks: EffectSinks;
  /** Keeps the open bot match at each point end (#2407). */
  openMatch?: Pick<OpenMatchSink, 'write'>;
  /** Per tick: update the tilt buttons and the hint variant. */
  syncTiltUi(): void;
  /** Updates the game-over and online overlays. */
  renderGameOver(): void;
  /** Confirmed semantic result, refreshed even while simulation is held. */
  renderMatchStatus?(): void;
  renderReplayViewer?(): void;
  /** Pad navigation of replay controls, without sampling live gameplay devices. */
  pollReplayMenu?(): void;
  /** The zoom bar is on screen (menu open, bar not hidden); absent = never shown. */
  zoomBarShown?(): boolean;
  /** Drops an open zoom bar's preview as Cancel, without navigation. */
  cancelZoomBar?(): void;
  renderOnlineOverlays(): void;
  /** Visible toolbar bounds in app-local CSS pixels, cached by the UI adapter. */
  hudObstruction?(): Scene['hudObstruction'];
  /** Browser safe-area top inset; render receives a number, never reads the DOM. */
  hudSafeTop?(): number;
  /** Lower edge of the performance overlay's line above the score; 0 while it is off. */
  hudLine?(): number;
  /** Desktop with mouse: compact HUD (#280). Without the hook, the full size stays. */
  hudSize?(): HudSize;
  ctx: CanvasRenderingContext2D;
  now?: () => number;
  /** Reaction menu controller (wheel and sends), once per tick. */
  reactionUi?: { update(): void };
  /** Cosmetic randomness for bot reactions, independent of the sim and the effects stream; absent = bots stay silent. */
  botReactionRand?: () => number;
  /** Attract match behind onboarding (#1240): started or stopped once per tick, plus the fade veil after it. */
  attract?: { sync(): void; veil(): number };
  /** The HUD from the game-view chunk (#2088); null until it arrived. The menu draws no HUD, so a frame without it misses nothing. */
  hud?(): Pick<GameView, 'drawHudLayer' | 'hudLabels'> | null;
}

export function createFrame(d: FrameDeps) {
  const rng = d.rng ?? mathRng, fxRng = d.fxRng ?? createFxRng();
  const { app } = d, S = app.session, { fx, match, hud, fxState } = S;
  const screenCamera = d.screenCamera ?? createScreenCamera(S.camera);
  /** Stored fx flags as the scene runs them: Purist forces gimmicks off, the stored choice stays. */
  const shownFlags = (): FxFlags => shownFx(fx, visibleFeatures(S));
  /** Smash shake of the view: off by the settings switch or by reduced motion. Presentation only; nothing in sim reads it. */
  const shownShake = () => !fx.screenShake || d.reducedMotion?.() ? { x: 0, y: 0 } : impact.shake();
  const { clouds, glitter, sandTex } = d.scenery;
  const { particles, confetti, puffs, ripples, flagFlapT, gimmicks } = fxState;
  const liveBallServer = createBallServerTracker();
  let replayBallServer = createBallServerTracker(true), replayTracked: unknown = null;
  /** One seekable tracker per replay player, so a new replay never inherits the previous one's live frame. */
  const replayServer = (player: NonNullable<typeof S.replayPlayer>): Side => {
    if (replayTracked !== player) { replayTracked = player; replayBallServer = createBallServerTracker(true); }
    return replayBallServer(player.match);
  };

  const nowMs = (): number => (d.now ?? (() => performance.now()))();
  const botReactions = d.botReactionRand ? createBotReactions({
    reactions: S.reactions, rand: d.botReactionRand, now: nowMs,
    enabled: () => visibleFeatures(S).reactions && S.mode !== 'online' && !S.replayPlayer && !teamMatch(S),
    isBot: side => G.isBot(app, side),
  }) : null;
  let reactionMatch = -1;
  /** The arena the last frame painted: its water carries the sea gimmicks. */
  let shownArena: Arena | undefined;
  const sceneryView = d.sceneryView ?? {};
  /** The menu scene of the last frame: home with its cards, a panel over the beach, the wardrobe, the tournament board, or none of them. */
  let menuScene: ScreenId | null | undefined;
  const impact = createImpactMotion();
  let impactSource: MatchState | null = null, impactIdentity = -1, impactFrame = -1;
  let impactReplayHud: Scene['hud'] | null = null;
  /** Loose-piece springs per side (#2302): render-only, stepped once per tick from the drawn blob movement. */
  const swings = [newSwing(), newSwing()] as const;
  const confirmedSource = (): MatchState => S.replayPlayer?.doc ? S.replayPlayer.match : match;
  function syncImpactSource(): void {
    const source = confirmedSource(), replayHud = S.replayPlayer?.hud ?? null;
    if (source !== impactSource || S.matchIdentity !== impactIdentity || source.frame !== impactFrame || replayHud !== impactReplayHud || source.phase === 'menu') impact.reset(source);
    impactSource = source; impactIdentity = S.matchIdentity; impactFrame = source.frame; impactReplayHud = replayHud;
  }
  const observeContact: NonNullable<EffectSinks['onBallContact']> = e => {
    const source = confirmedSource();
    const cfg = S.replayPlayer?.doc ? configFromRules(S.replayPlayer.doc.rules, S.replayPlayer.doc.names) : G.matchConfig(app);
    impact.contact(e, source, cfg.netTop, e.kind === 'hit' ? sizeOf(cfg, e.idx) : cfg.blobK);
    if (e.kind === 'hit' && !e.place) kickSwing(swings[e.idx], source.ball.vx);
  };
  const hitSound: EffectSinks['hitSound'] = (idx, smash) => {
    const ball = confirmedSource().ball;
    d.sinks.hitSound(idx, smash, Math.hypot(ball.vx, ball.vy));
  };
  const impactSinks: EffectSinks = Object.assign(Object.create(d.sinks) as EffectSinks, {
    onBallContact: (e: Parameters<typeof observeContact>[0]) => { observeContact(e); d.sinks.onBallContact?.(e); }, hitSound,
  });

  function stepGame(): void {
    if (S.replayPlayer) {
      const player = S.replayPlayer;
      d.pollReplayMenu?.();
      if (S.replayPlayer !== player) return; // Back may dispose the player during the menu action.
      updateParticles(fxState);
      fxState.actors.length = 0; fxState.extra = null;   // a replay runs no scenery plan, so no actor of the last live match stays frozen in it
      player.advance(events => {
        // Explicit allowlist: playback never enters live match/result/progression callbacks.
        for (const e of events) {
          if (e.kind === 'hit' || e.kind === 'wall' || e.kind === 'net' || e.kind === 'point') observeContact(e);
          switch (e.kind) {
          case 'hit': hitSound(e.idx, e.smash); d.sinks.spawnParticles(e.x, e.y, player.match.blobs[e.place ?? e.idx]!.color, e.smash ? 12 : 6); break;
          case 'wall': d.sinks.wallSound(); break;
          case 'net': d.sinks.netSound(); break;
          case 'point': if (e.reason === 'ground') d.sinks.sandSound(); if (e.ends) d.sinks.matchEndSound(e.winner, e.ends); else d.sinks.pointSound(e.winner); break;
          case 'countdownTick': d.sinks.countdownSound(e.n); break;
          case 'serveStart': d.sinks.serveSound(); break;
          case 'jump': d.sinks.jumpSound(e.idx); d.sinks.sandSpray(e.x, 8, false); break;
          case 'land': d.sinks.landSound(e.idx); d.sinks.sandSpray(e.x, 16, true); break;
          }
        }
      }, () => d.sinks.matchPointSound?.());
      return;
    }
    // Observe pause/resume for device calibration even while replay simulation/sampling is held.
    if ((S.mode === 'online' && S.online.phase === 'playing') || (S.mode !== 'online' && match.phase === 'paused')) {
      d.input.poll(); d.syncTiltUi();
    }
    if (S.matchIdentity !== reactionMatch) { reactionMatch = S.matchIdentity; S.reactions.clear(); botReactions?.reset(); }   // a new match starts with a clean gate and no bubble
    G.tickGame(app, {
      rng, reducedMotion: d.reducedMotion, onEvents: botReactions ? events => botReactions.observe(events, match) : undefined, controls: () => { if (S.mode !== 'online') { d.input.poll(); d.syncTiltUi(); } return d.input.sample(); }, sinks: impactSinks, openMatch: d.openMatch,
      updateDecor(tickFrame) {
        const scenerySeed = S.mode === 'online' ? sceneryFrom(S.online.seed) : d.scenerySeed ?? fxState.scenery.seed;
        if (fxState.scenery.seed !== scenerySeed) restartScenery(fxState, scenerySeed);   // a new online match, a rematch or the way back to local play
        updateClouds(clouds, fxRng, view);
        updateGimmicks(fxState, fxRng, { arena: S.arena, shown: shownArena, fx: shownFlags(), view: sceneryView.current ?? view, night: isNight(shownDaytime(S.daytime, visibleFeatures(S))), seasons: d.seasons?.() ?? [], reducedMotion: d.reducedMotion?.() ?? false, match: extraMatch() }, S.mode === 'online' ? tickFrame : undefined);
        updateParticles(fxState);
        updateConfetti(fxState, fxRng, { particlesOn: fx.particles, phase: match.phase, tickFrame, zoomActive: !!hud.zoomFx, view, blobs: match.blobs, faces: S.faces, celebrates: side => !G.deviceLost(app, side) });
      },
    });
  }
  /** What the small figure of the arena follows (#2943): the confirmed match, online too. Menus have none. */
  function extraMatch(): ExtraMatch | undefined {
    if (!isMatchPresent(match.phase)) return undefined;
    return { identity: S.matchIdentity, points: match.score[0] + match.score[1], target: G.effTarget(app), over: match.phase === 'over', ballX: teamMatch(S) ? match.ball.x * W / TEAM_W : match.ball.x,
      smashes: match.stats.smashes[0] + match.stats.smashes[1], setBreak: match.phase === 'setend' ? match.setScores.length : 0,
      scorer: match.score[0] + match.score[1] + match.setScores.length ? match.blobs[match.server].color : undefined };
  }
  /** The match the screen shows right now: replay player, online prediction preview or the live match. */
  function shownSource(): MatchState {
    const player = S.replayPlayer;
    if (player?.doc) return player.match;
    return S.mode === 'online' && isLive(S.online.phase) ? S.online.runner?.preview ?? match : match;
  }
  /** Ball/blob/trail positions at the start of the newest tick; the draw blends from here to the live ones. Render-side only. */
  const interp = createInterpolator();
  const decorState: Scene['decor'] = { particles, confetti, puffs, ripples, flagFlapT, sunFlash: fxState.sunFlash, gimmicks, actors: fxState.actors, shells: fxState.shells, clouds, glitter, sandTex };
  const decorInterp = createDecorInterpolator(decorState);
  const cameraInterp = createTickBlend<CameraView>(['x', 'y', 'zoom', 'ax', 'ay']);
  let cameraTick: CameraView | null = null;
  const hudInterp = createTickBlend<Scene['hud']>(['msgTimer', 'reasonTimer']);
  const scoreInterp = createTickBlend<NonNullable<Scene['hud']['scoreFx']>>(['t']);
  const zoomInterp = createTickBlend<NonNullable<Scene['hud']['zoomFx']>>(['t']);
  let priorHud: Scene['hud'] | null = null, priorScore: Scene['hud']['scoreFx'] = null, priorZoom: Scene['hud']['zoomFx'] = null;
  function shownHud(source: Scene['hud'], alpha: number): Scene['hud'] {
    if (alpha >= 1 || source !== priorHud) return source; // a replay seek replaces the HUD
    const drawn = hudInterp.view(source, alpha);
    drawn.scoreFx = source.scoreFx && source.scoreFx === priorScore ? scoreInterp.view(source.scoreFx, alpha) : source.scoreFx;
    drawn.zoomFx = source.zoomFx && source.zoomFx === priorZoom ? zoomInterp.view(source.zoomFx, alpha) : source.zoomFx;
    return drawn;
  }
  function shownDecor(alpha: number): Scene['decor'] {
    decorState.sunFlash = fxState.sunFlash; decorState.shells = fxState.shells; decorState.extra = fxState.extra;
    return decorInterp.view(alpha);
  }
  const corrections = (): number => S.mode === 'online' ? S.online.runner?.netStats().corrections ?? 0 : 0;
  /** Trail opacity 0..1, smoothed once per tick from the ball speed (render-side, never fed back into the sim). */
  let trailIntensity = 0;
  /**
   * The beach at the home size with its ground line under the figure of the current camera. The painted stage depends on the width of
   * its view, so one size for all menu scenes also keeps the cached stage through every camera tween. Undefined: the camera shows just that.
   * The board covers the beach alone, so it shows the home view itself instead of its own camera's ground line.
   */
  let homeSeen: ReturnType<NonNullable<typeof d.homeView>> | undefined;
  function beachView(board: boolean): View | undefined {
    // The closed menu behind the tournament board has no layout to read: the board keeps the last home view, unless the window changed.
    const home = board ? homeSeen : homeSeen = d.homeView?.();
    if (!home) return undefined;
    const { width, height } = home, fitted = cameraTransform(width, height, home.camera), { s, ox } = fitted;
    if (board && (Math.abs((view.x1 - view.x0) * view.s - width) > 1 || Math.abs((view.y1 - view.y0) * view.s - height) > 1)) return undefined;
    if (s === view.s && ox === view.ox) return undefined;
    const oy = board ? fitted.oy : view.oy + (view.s - s) * GROUND;
    return { s, ox, oy, dpr: view.dpr, x0: -ox / s, x1: (width - ox) / s, y0: -oy / s, y1: (height - oy) / s };
  }
  /** Starts decoding the drawings the scene shows (#1460): label marks and bubbles decode on demand; the canvas holds them back until ready. */
  function withDrawings(scene: Scene): Scene {
    const hud = d.hud?.() ?? null;
    if (hud) scene.drawHud = hud.drawHudLayer;
    const doc = S.replayPlayer?.doc;
    const id = doc ? doc.scenery?.arena ?? (doc.rules.custom.on ? arenaOf(doc.rules.custom.arena, doc.seed) : undefined) : S.arena;
    const art = arenaArt();
    const board = !doc && match.phase === 'tourney' && !!scene.noFigures;
    const screen = !doc && (match.phase === 'menu' || S.attract) ? d.visibleScreen() : null;
    const opened = board ? 'tour' : screen === 'm-inventory' || screen && screenMeta(screen).emptyBeach ? screen : scene.lobby ? 'm-step1' : null;
    if (opened !== menuScene) { if (menuScene !== undefined) menuSceneChanged(); menuScene = opened; }
    if (id && art && (doc || isMatchPresent(scene.match.phase))) {
      scene.arena = { draw: art.drawArena, id, owner: fxState, identity: doc?.id ?? S.matchIdentity, reduced: d.reducedMotion?.() ?? false, week: runningWeek(doc ? doc.scenery?.seasons : d.seasons?.()) };
    } else if (opened && art && !homeArenaHeld()) {
      // The menus show one beach in the menu's own time of day. Art that came late waits for the next of them.
      scene.backdrop = beachView(board);
      scene.arena = { draw: art.drawArena, id: 'beach', owner: fxState, identity: 'home', reduced: d.reducedMotion?.() ?? false };
    } else art?.forgetArena(fxState);
    shownArena = scene.arena?.id; sceneryView.current = scene.backdrop;
    if (hud) requestParticipantMarks(hud.hudLabels(scene.names, scene.levels, scene.countries, scene.rules, scene.showLevel, scene.replay).map(label => label.mark));
    return scene;
  }
  /** In-game zoom-out (#1559): the live slider value while the zoom bar is open, the stored value on a court in play or in a replay; menus, boards and the attract match see Default. */
  function courtZoom(): number {
    if (S.viewZoomPreview !== null) return S.viewZoomPreview;
    if (S.attract) return 1;
    if (S.replayPlayer?.doc) return S.viewZoom ?? 1;
    const phase = shownSource().phase;
    return phase === 'menu' || phase === 'tourney' ? 1 : S.viewZoom ?? 1;
  }
  function applyView(alpha = 1): void {
    // One place for every way the bar disappears besides Save and Cancel (online end, rematch, menu closed): the preview goes as on Cancel.
    if (S.viewZoomPreview !== null && !(d.zoomBarShown?.() ?? false)) { d.cancelZoomBar?.(); S.viewZoomPreview = null; }
    setCourtZoom(courtZoom());
    // Navigation and resize may replace cur outside the tick: those jumps draw immediately.
    applyCamera(S.camera.cur === cameraTick ? cameraInterp.view(S.camera.cur, alpha) : S.camera.cur);
  }
  /** The court behind the zoom bar opened from the main menu: both players and the ball at their start places, drawn still (no simulation runs it). */
  let stillCourt: MatchState | null = null;
  function stillCourtOf(menu: MatchState): MatchState {
    if (!stillCourt) {
      const [a, b] = menu.blobs;
      stillCourt = newMatchState([[a.color, a.light], [b.color, b.light]], [G.nameOf(app, 0), G.nameOf(app, 1)]);
      stillCourt.phase = 'paused';
    }
    return stillCourt;
  }
  /** Swing angles for the scene: only a present match bends loose pieces; menus, the wardrobe and the bracket draw them at rest. */
  function shownSwing(phase: string, alpha: number): Scene['swing'] {
    return isMatchPresent(phase) ? [swingAt(swings[0], alpha), swingAt(swings[1], alpha)] : undefined;
  }
  /** The per-side values of a Bonus Run (#2976) for the drawing. */
  function liveRun(): Pick<Scene['rules'], 'run'> { const { run } = G.ruleInputs(S); return run ? { run: runConfig(run) } : {}; }
  function buildScene(alpha = 1): Scene {
    syncImpactSource();
    let shownMatch = interp.view(shownSource(), alpha);
    if (S.viewZoomPreview === null) stillCourt = null;
    else if (shownMatch.phase === 'menu') shownMatch = stillCourtOf(shownMatch);
    const menuScreen = match.phase === 'menu' ? d.visibleScreen() : null;
    const preview = menuScreen === 'm-inventory' ? d.menuColorPreview?.() : null;
    if (preview) {
      const [color, light] = COLORS[preview];
      // Copy presentation data only: language/chip saves and wardrobe previews must never persist the color.
      shownMatch = { ...shownMatch, blobs: [{ ...shownMatch.blobs[0], color, light }, shownMatch.blobs[1]] };
    }
    const lobby = screenCamera.isHome(menuScreen, match.phase);
    if (lobby) shownMatch = { ...shownMatch, blobs: [{ ...shownMatch.blobs[0], x: HOME_BLOB_X }, shownMatch.blobs[1]] };   // presentation only, like the colour preview
    const player = S.replayPlayer, doc = player?.doc;
    if (player && doc) {
      const cfg = configFromRules(doc.rules, doc.names);
      return {
        view, hudView, match: shownMatch, trailIntensity, swing: shownSwing(shownMatch.phase, alpha), ballDeformation: impact.ball(), impactShake: shownShake(), rng: fxRng, fx: shownFlags(), daytime: shownDaytime(player.daytime ?? (doc.rules.custom.on ? fixedDaytime(doc.rules.custom.daytime) : undefined) ?? S.daytime, visibleFeatures(S)), colorEffects: visibleFeatures(S).skins,
        ballStyle: BALL_STYLES[doc.ballBySide ? doc.ballBySide[replayServer(player)] : legacyReplayBall(doc.ballStyle)], look: d.input.look,
        faces: [player.faces[0].kind, player.faces[1].kind], skins: [drawableSkin(doc.skins[0]), drawableSkin(doc.skins[1])],
        rules: { mode: doc.rules.team ? '2p' : doc.rules.mode, netTop: cfg.netTop, blobK: cfg.blobK, timeLimit: cfg.timeLimit, catchUp: cfg.catchUp, speedUp: cfg.speedUp, ballR: cfg.ballR, maxTouches: cfg.maxTouches, sets: cfg.sets, twoHumans: !!doc.rules.team || (doc.rules.mode !== 'bot' && doc.rules.mode !== 'bots'), levelName: t(diffKey(cfg.level)), level: cfg.level },
        hud: shownHud(player.hud, alpha), hudSafeTop: d.hudSafeTop?.() ?? 0, hudLine: d.hudLine?.() ?? 0, hudSize: d.hudSize?.() ?? 'full',
        // Recordings carry no level; the country is in the document since #1095, older ones show the neutral flag (#283).
        names: doc.names, levels: [null, null], countries: doc.countries ?? [null, null], showLevel: false, replay: !doc.rules.team, streak: { cur: 0, best: 0 },
        decor: shownDecor(alpha),
        ...(doc.rules.team ? { team: { skins: [drawableSkin(doc.mates?.[0].skin ?? defaultSkinRef()), drawableSkin(doc.mates?.[1].skin ?? defaultSkinRef())], faces: [player.faces[2]!.kind, player.faces[3]!.kind] } } : {}),
      };
    }
    const level = effectiveBotLevel(S), looks = teamMatch(S)?.looks;
    const screen = d.visibleScreen();
    const set = S.viewZoomPreview === null ? shownSet(match.phase, screen, lobby) : { figures: true, bounds: true, net: !lobby };
    const ballScreen = lobby ? 'm-step1' : screen;
    const ballKind = lobby ? 'home' : screen ? screenMeta(screen).ball : undefined;
    const menuBall = match.phase === 'menu' && set.figures && ballScreen && ballKind
      ? { ...(d.menuBallPlacement?.(ballScreen, shownMatch.blobs[0].x) ?? restingMenuBall(shownMatch.blobs[0].x - 94)),
        radius: BALL_R0, style: BALL_STYLES[ballKind === 'wardrobe' ? d.menuBallPreview?.() ?? equippedBall(S.profile) : equippedBall(S.profile)] }
      : undefined;
    return {
      view, hudView, match: shownMatch, trailIntensity, swing: shownSwing(shownMatch.phase, alpha), ballDeformation: impact.ball(), impactShake: shownShake(), menuBall, lobby, noNet: !set.net, noFigures: !set.figures, noBounds: !set.bounds || !!S.attract,
      resultMatch: S.mode === 'online' ? match : undefined, rng: fxRng, fx: shownFlags(), daytime: shownDaytime(S.daytime, visibleFeatures(S)), colorEffects: visibleFeatures(S).skins, ballStyle: BALL_STYLES[S.ballBySide[liveBallServer(shownMatch)]], look: d.input.look,
      faces: [S.faces[0].kind, S.faces[1].kind], skins: [drawableSkin(S.skins[0]), drawableSkin(S.skins[1])],
      rules: { mode: looks ? '2p' : S.mode, ...(match.phase === 'menu' ? {} : { netTop: netTop(G.ruleInputs(S)), blobK: blobK(G.ruleInputs(S)), ...ruleFlags(G.ruleInputs(S)), ...liveRun() }), ballR: S.ballR, maxTouches: S.maxTouches, sets: G.effSets(app), twoHumans: !!looks || G.bothNamed(app), levelName: t(diffKey(level)), level },
      reactions: [S.reactions.bubble(0, nowMs()), S.reactions.bubble(1, nowMs())], attract: !!S.attract, veil: d.attract?.veil(),
      hud: shownHud(hud, alpha), hudSafeTop: d.hudSafeTop?.() ?? 0, hudLine: d.hudLine?.() ?? 0, hudObstruction: d.hudObstruction?.(), hudSize: d.hudSize?.() ?? 'full',
      names: [G.nameOf(app, 0), G.nameOf(app, 1)], levels: S.playerLevels, countries: S.playerCountries, showLevel: visibleFeatures(S).progression, streak: S.streaks[level],
      ...(looks && match.phase !== 'menu' ? { levels: [null, null], countries: [null, null], team: { skins: [drawableSkin(looks[2].skin), drawableSkin(looks[3].skin)], faces: [S.mateFaces[0].kind, S.mateFaces[1].kind] } } : {}),
      decor: shownDecor(alpha),
    };
  }
  return {
    buildScene,
    step(): void {
      // Zoom belongs only to the main menu with its overlays and the wardrobe; every other view and the match see zoom 1.
      // Unscaled time: turbo/custom speed do not change the tween duration.
      // (When a view shows, `router.onShow` already resets the zoom before the next draw; this catches hide()/hideAll().)
      d.attract?.sync();
      const screen = d.visibleScreen();
      screenCamera.sync(screen, match.phase);
      cameraInterp.capture(S.camera.cur);
      stepCamera(S.camera, TICK_MS / G.speedFactor(app)); cameraTick = S.camera.cur; applyView();
      shownDecor(1); decorInterp.capture();
      priorHud = S.replayPlayer?.doc ? S.replayPlayer.hud : hud;
      hudInterp.capture(priorHud); priorScore = priorHud.scoreFx; priorZoom = priorHud.zoomFx;
      if (priorScore) scoreInterp.capture(priorScore);
      if (priorZoom) zoomInterp.capture(priorZoom);
      const shownBefore = shownSource(), frameBefore = shownBefore.frame;
      interp.beginTick(shownBefore, corrections());
      const source = confirmedSource();
      syncImpactSource();
      const priorBall = { frame: source.frame, vx: source.ball.vx, vy: source.ball.vy, phase: source.phase };
      stepGame();
      // The dead ball keeps bouncing after point/set/game end without emitting sim events.
      // Sample only the confirmed source; prediction corrections never create contacts.
      const after = confirmedSource();
      if (after.frame === priorBall.frame + 1 && (priorBall.phase === 'point' || priorBall.phase === 'setend' || priorBall.phase === 'over')) {
        if (priorBall.vy > 1 && after.ball.vy < 0) observeContact({ kind: 'point', reason: 'ground', winner: 0, greedy: false, x: after.ball.x, y: after.ball.y });
        if (priorBall.vx * after.ball.vx < 0) observeContact({ kind: 'wall' });
      }
      impact.advance(confirmedSource()); impactFrame = confirmedSource().frame;
      const shownAfterTick = shownSource(), runner = S.online.runner;
      interp.endTick(shownAfterTick, corrections(), S.mode === 'online' && runner?.preview === shownAfterTick ? runner.previousPositions : null);
      const shown = shownSource(), steps = interp.blobSteps(shown);
      const swing = swingTick({ moved: !!steps, sameSource: shown === shownBefore, sameFrame: shown.frame === frameBefore, phase: shown.phase });
      if (swing === 'step' && steps) swings.forEach((s, i) => stepSwing(s, steps[i].x, steps[i].y, i === 0 ? 1 : -1));
      else swings.forEach(swing === 'hold' ? holdSwing : resetSwing);
      trailIntensity = smoothTrail(trailIntensity, trailTarget(Math.hypot(shown.ball.vx, shown.ball.vy), fx.particles && shown.phase === 'play' && shown.trail.length > 2));
      d.reactionUi?.update();
      if (S.replayPlayer) d.renderReplayViewer?.();
      if (!S.replayPlayer) { d.renderGameOver(); d.renderOnlineOverlays(); }
    },
    draw(alpha = 1, paint = true): void { if (!S.replayPlayer) d.renderMatchStatus?.(); if (!S.replayPlayer && S.mode === 'online') S.online.runner?.recordFrame((d.now ?? (() => performance.now()))()); applyView(alpha); if (paint) drawFrame(d.ctx, withDrawings(buildScene(alpha))); },
  };
}
