import { BALL_R0, GROUND } from '../config/constants';
import type { FxFlags, Profile } from '../config/types';
import type { Daytime } from '../data/daytime';
import { shownDaytime, visibleFeatures } from '../profile/features';
import { daytimeLook, sunPosition } from '../render/daytime';
import { sceneFx, sceneHit, type SceneFxEnv } from '../fx/scene-fx';
import { tapExtra } from '../fx/arena-extras';
import { catPurr, cuckooCall, dogWhistle, dragonBubbles, glassRing, splash } from '../audio/sfx';
import type { ArenaExtraId } from '../config/arena-extras';
import type { Cloud } from '../fx/clouds';
import type { FxState } from '../fx/state';
import type { SceneClick } from '../input/types';
import type { Rng } from '../sim/rng';
import { naturalAnchor, type View } from '../render/view';
import { isIdentity, setCameraTarget, retargetWardrobe, wardrobeTarget, homeTarget, HOME_BLOB_X, HOME_TWEEN_MS, WARDROBE_HEAD_ABOVE_GROUND, WARDROBE_TWEEN_MS, type Camera, type CameraState, type HomeViewport, type WardrobeViewport } from '../game/camera';

/** What clicks into the scene need. Every read is a live object or thunk; the sim stays untouched. */
export interface SceneInteractionDeps {
  arena?(): ReturnType<typeof import('../render/arenas').activeArena>;
  view: { ox: number; oy: number; s: number; y0: number; x0?: number; x1?: number; y1?: number };
  fx: FxFlags;
  fxState: FxState;
  rng: Rng;
  session: { readonly profile: Profile | null; readonly ballR: number; readonly daytime: Daytime; readonly purist: boolean };
  match: { readonly phase: string; readonly ball: { x: number; y: number } };
  blobs: readonly { x: number; y: number }[];
  clouds: readonly Cloud[];
  menuOpen(): boolean;
  /** Matches the renderer's net visibility for the currently shown scene. */
  postVisible?(): boolean;
  /** The view that paints the scenery, when that is not `view`: the wardrobe camera is closer than its beach. */
  sceneryView?(): View | undefined;
  /** Whether the shown scene has its wobbles, and its flag poles; absent: yes. */
  figuresVisible?(): boolean;
  boundsVisible?(): boolean;
  /** Top edge of the drawn net (#1691). */
  netTop?(): number;
  /** Main menu (#577): placement of the resting menu ball (with its own transform), or undefined when the free menu is not showing it. */
  menuBallAt?(): { ball: { x: number; y: number }; transform?: { s: number; ox: number; oy: number } } | undefined;
  /** Rerolls the flagged Random picks among `kinds`; true when a pick changed. */
  rerollPicks?(kinds: readonly ('ball' | 'color')[]): boolean;
  /** The profile's secret counter (achievements). */
  secret(key: string): void;
}

export interface SceneInteraction {
  /**
   * One click into the scene (canvas CSS pixels), one scene hit test: in a match it counts the secret of the hit target
   * while the menu is closed; on the free main menu (#577) the menu ball rerolls the Random ball and blob 0 the Random colour.
   * Then the click effect (sun, post knock, gimmick reaction, sand puffs, water splashes).
   * A press on the figure of an arena does nothing yet: it returns the answer for the case that the press turns out to be a tap.
   */
  sceneClick(canvasX: number, canvasY: number, click: SceneClick): (() => void) | undefined;
}

const ARENA_COUNTERS: Record<string, string> = {
  fruit: 'coconuts', window: 'windows', beacon: 'beacon', radio: 'radio', flip: 'cactus', lantern: 'lanterns',
};

/** The extras are silent by themselves; only a tap of the player makes a sound (#2943). */
const EXTRA_SOUNDS: Record<ArenaExtraId, () => void> = { cat: catPurr, flower: glassRing, dogs: dogWhistle, cuckoo: cuckooCall, chameleon: () => {}, dragon: dragonBubbles, keeper: splash, sweeper: () => {} };

export function createSceneInteraction(d: SceneInteractionDeps): SceneInteraction {
  /** Sun of the current time of day as a click target (undefined at night). */
  const scenery = () => d.sceneryView?.() ?? d.view;
  const sunHit = () => sunPosition(daytimeLook(shownDaytime(d.session.daytime, visibleFeatures(d.session))), scenery().y0) ?? undefined;
  const world = (cx: number, cy: number, v: { ox: number; oy: number; s: number } = d.view) => [(cx - v.ox) / v.s, (cy - v.oy) / v.s] as const;
  function fxEnv(sun: { x: number; y: number } | undefined, pointerType: string): SceneFxEnv {
    const seen = scenery();
    const placement = d.menuBallAt?.(), transform = placement?.transform ?? d.view;
    // The home prop has its own stationary transform, including its smaller scale (#1126).
    const menuBall = placement ? {
      x: (transform.ox + placement.ball.x * transform.s - d.view.ox) / d.view.s,
      y: (transform.oy + placement.ball.y * transform.s - d.view.oy) / d.view.s,
      radius: BALL_R0, scale: transform.s / d.view.s,
    } : undefined;
    // Home draws only blob 0, centred; other menus and matches keep their existing targets.
    const blobs = d.figuresVisible?.() === false ? [] : placement ? d.blobs.slice(0, 1).map(b => ({ ...b, x: HOME_BLOB_X })) : d.blobs;
    // legacy: the old secret test `sunHit() !== null` was always true (undefined, never null); behaviour stays, hence no night check:
    // at night the effects skip the sun, but the secret still counts the legacy sun spot
    return { fx: sun ? d.fx : { ...d.fx, sun: false }, sunPos: sun, secretSun: !sun && d.fx.sun, postVisible: d.postVisible?.(), boundsVisible: d.boundsVisible?.(), netTop: d.netTop?.(), menuBall, viewY0: seen.y0, viewScale: seen.s, pointerType,
      visibleBounds: seen.x0 !== undefined && seen.x1 !== undefined && seen.y1 !== undefined
        ? { x0: seen.x0, x1: seen.x1, y0: seen.y0, y1: seen.y1 } : undefined,
      phase: d.match.phase, ball: d.match.ball, ballR: d.session.ballR, blobs, clouds: d.clouds };
  }
  return {
    sceneClick(canvasX, canvasY, { ground, pointerType = 'mouse', menu = false, figure = false }) {
      let answer: (() => void) | undefined;
      const [wx, wy] = world(canvasX, canvasY), [sx, sy] = world(canvasX, canvasY, scenery());   // figures and grains; what the scenery paints
      const arena = menu ? undefined : d.arena?.();
      const env = { ...fxEnv(arena ? arena.sun() : sunHit(), pointerType), sceneryPoint: { x: sx, y: sy } };
      if (arena) {
        env.secretSun = false;
        env.fx = { ...env.fx, sea: arena.sea, gimmicks: env.fx.gimmicks && !d.session.purist };
        env.backgroundTap = () => {
          const extra = figure && !d.menuOpen() ? arena.tapExtra(sx, sy, scenery().s) : null;
          if (extra) { answer = () => { if (!d.menuOpen() && d.fxState.extra?.id === extra.id && tapExtra(d.fxState, extra.part)) EXTRA_SOUNDS[extra.id](); }; return; }
          const reaction = arena.tap(sx, sy, ground);
          if (!reaction || !d.session.profile || d.menuOpen()) return;
          const counter = ARENA_COUNTERS[reaction];
          if (counter) d.secret(counter);
        };
      }
      const hits = sceneHit(d.fxState, env, wx, wy);
      if (menu) {
        // Home shows only blob 0, in the middle (#1126), and `env.blobs` matches it whenever the menu ball shows.
        if (env.menuBall && d.rerollPicks) { if (hits.menuBall) d.rerollPicks(['ball']); else if (hits.blob) d.rerollPicks(['color']); }
      } else if (hits.secret && d.session.profile && !d.menuOpen()) d.secret(hits.secret === 'ball' ? 'deadball' : hits.secret);   // the net post's knock sound comes from sceneFx
      sceneFx(d.fxState, d.rng, env, wx, wy, ground, hits);
      return answer;
    },
  };
}

export interface WardrobeCameraDeps {
  camera: CameraState;
  /** x of blob 0 (wardrobe focus). */
  blobX(): number;
  isPortrait(): boolean;
  isCompact(): boolean;
  reducedMotion(): boolean;
  layout?(): WardrobeViewport;
  /** Leaving the wardrobe returns to the zoomed home view (#1126); without it, to the natural view. */
  home?(): Camera;
}

export interface WardrobeCamera {
  /** Wardrobe camera on/off: full figure and ball. Off = back to the natural view (tween). */
  focus(on: boolean): void;
  /** Rotation with the wardrobe open: derive the target from the new orientation instead of keeping the old one. */
  reorient(): void;
}

export function createWardrobeCamera(d: WardrobeCameraDeps): WardrobeCamera {
  const headY = GROUND - WARDROBE_HEAD_ABOVE_GROUND;
  return {
    focus(on) {
      const cam = d.camera, x = d.blobX();
      const natural: Camera = { x, y: headY, zoom: 1, ...naturalAnchor(x, headY) };
      const to = on ? wardrobeTarget(d.isPortrait(), x, d.isCompact(), d.layout?.()) : d.home?.() ?? natural;
      if (Object.keys(to).every(key => to[key as keyof Camera] === cam.to[key as keyof Camera])) return;
      setCameraTarget(cam, to, d.reducedMotion() ? 0 : WARDROBE_TWEEN_MS, isIdentity(cam.cur) ? natural : cam.cur);
    },
    reorient() { retargetWardrobe(d.camera, d.isPortrait(), d.blobX(), d.isCompact(), d.layout?.()); },
  };
}

export interface HomeCameraDeps {
  camera: CameraState;
  blobX(): number;
  reducedMotion(): boolean;
  layout(): HomeViewport;
}

/** The home view (#1126): the game canvas shows the player's wobble large, scaled into the free stage of the Lobby layout. */
export interface HomeCamera {
  /** The zoomed target for the current layout. */
  target(): Camera;
  /** The home screen became visible: tween (or jump) from wherever the camera is. */
  focus(): void;
  /** The layout changed while home is open: move the target, keep a running tween's progress. */
  reorient(): void;
}

export function createHomeCamera(d: HomeCameraDeps): HomeCamera {
  const target = () => homeTarget(d.blobX(), d.layout());
  const same = (a: Camera, b: Camera) => (Object.keys(a) as (keyof Camera)[]).every(k => a[k] === b[k]);
  return {
    target,
    focus() {
      const cam = d.camera, to = target();
      if (same(to, cam.to)) return;
      // From the natural view the scene zooms in; from an already zoomed view (wardrobe) the running tween continues.
      const natural: Camera = { x: to.x, y: to.y, zoom: 1, ...naturalAnchor(to.x, to.y) };
      setCameraTarget(cam, to, d.reducedMotion() ? 0 : HOME_TWEEN_MS, isIdentity(cam.cur) ? natural : cam.cur);
    },
    reorient() {
      const cam = d.camera, to = target();
      if (cam.t < cam.dur) cam.to = to;
      else if (!same(to, cam.to)) setCameraTarget(cam, to, 0);
    },
  };
}
