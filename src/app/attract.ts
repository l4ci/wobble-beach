import * as G from '../game/session';
import type { MatchStartDeps } from '../game/session';
import type { AppState } from '../game/state';
import type { ScreenId } from '../config/screens';
import type { Rng } from '../sim/rng';

/** Ticks of the fade into the home scene after the attract match (300 ms at 60 Hz). */
export const ATTRACT_FADE_TICKS = 18;

export interface AttractDeps {
  app: AppState;
  deps(): MatchStartDeps;
  rng: Rng;
  visibleScreen(): ScreenId | null;
  /** The view inside the onboarding card; the profile form shows the home scene with the colour preview. */
  onboardingView(): 'start' | 'profile' | 'login';
  /** True when the random bot looks can draw (#2091); false starts their load, and the next tick asks again. Absent: always. */
  skinPartsReady?(): boolean;
}

/**
 * Attract match behind onboarding (#1240). It runs while a player without a profile sees the onboarding start or
 * login view, and nowhere else. `sync()` runs once per tick, before the simulation, so every way into or out of
 * that state (boot, "New here", "Back", a created profile, a sign-in) starts or stops it without its own hook.
 * Showing another screen also calls `leave()`, so the next screen never sees the attract match (or its borrowed mode).
 */
export function createAttract(d: AttractDeps) {
  const s = d.app.session;
  let veilTicks = 0;
  const wanted = (): boolean => !s.profile && !s.replayPlayer && (s.attract !== null || s.mode !== 'online')
    && d.visibleScreen() === 'm-onboard' && d.onboardingView() !== 'profile';
  function leave(): void {
    if (!s.attract || wanted()) return;
    G.stopAttract(d.app, d.rng);
    // "New here": the home scene with the colour preview fades in; any other exit (a created profile) cuts.
    if (d.visibleScreen() === 'm-onboard') veilTicks = ATTRACT_FADE_TICKS;
  }
  return {
    sync(): void {
      if (veilTicks > 0) veilTicks--;
      if (!s.attract && wanted()) { if (d.skinPartsReady?.() ?? true) { G.startAttract(d.app, d.deps()); veilTicks = 0; } }
      else leave();
    },
    /**
     * Stops the attract match at once when its state has ended, without waiting for the next tick; never starts one.
     * A screen change calls it: a match started from the next screen before any tick must not be stopped with it.
     */
    leave,
    /** Opacity of the dark veil over the scene while the home scene fades in. */
    veil(): number { return veilTicks / ATTRACT_FADE_TICKS; },
  };
}
