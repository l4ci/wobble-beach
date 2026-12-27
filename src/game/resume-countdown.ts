import { RESUME_COUNTDOWN_MS, TICK_HZ } from '../config/constants';
import type { PendingZoom, ZoomFx } from '../config/hud-state';
import { PAUSE_BUDGET_MS } from '../config/net';
import type { Side } from '../sim/types';
import type { EffectSinks } from './effects-bridge';
import { showZoom, ZOOM_HOLD_T } from './hud-state';
import { speedFactor } from './match-rules';
import type { PauseEnv, PauseState } from './pause-machine';
import type { AppState } from './state';

/**
 * 3, 2, 1 after a pause (#2966), before the match moves again. No part of the simulation: the match stands at its tick, nothing is
 * recorded. A local match counts its own ticks here; online the pause protocol holds both sides (`pause-machine.ts`).
 */
export interface ResumeCountdown {
  /** Ticks left of a local countdown; online the protocol knows. */
  ticks: number;
  /** The number on screen, and the texts it stands in for: they return when it is over. */
  shown: ZoomFx | null; zoom: ZoomFx | null; pending: PendingZoom | null;
}

const localTicks = (app: AppState): number => Math.round(RESUME_COUNTDOWN_MS / 1000 * TICK_HZ * speedFactor(app));
const begin = (app: AppState, ticks: number): ResumeCountdown => {
  const { zoomFx, pendingZoom } = app.session.hud;
  return app.session.resume = { ticks, shown: null, zoom: zoomFx, pending: pendingZoom };
};

/** A local pause ended. The countdown of the match start goes on by itself, and a result needs none. */
export function beginResume(app: AppState): void {
  const { phase } = app.session.match;
  if (phase !== 'countdown' && phase !== 'over') begin(app, localTicks(app));
}

/** Over or interrupted. A text that replaced the number meanwhile (the end of the match) stays. */
export function endResume(app: AppState): void {
  const s = app.session, r = s.resume;
  s.resume = null;
  if (r?.shown && s.hud.zoomFx === r.shown) { s.hud.zoomFx = r.zoom; s.hud.pendingZoom = r.pending; }
}

/** Shows the number for the share `left` (1 to 0) of the countdown; `still`: at its full size, without the zoom. */
function show(app: AppState, left: number, sinks: Pick<EffectSinks, 'countdownSound'>, still: boolean): void {
  const hud = app.session.hud, r = app.session.resume ?? begin(app, 0), n = Math.max(1, Math.ceil(left * 3));
  if (r.shown?.text !== String(n)) {
    showZoom(hud, String(n), '#ffffff'); r.shown = hud.zoomFx!;
    if (still) r.shown.t = ZOOM_HOLD_T;
    sinks.countdownSound(n);
  } else if (!still) r.shown.t++;
}

/** One tick of a local match: true while the countdown holds it. */
export function holdsLocal(app: AppState, sinks: Pick<EffectSinks, 'countdownSound'>, still: boolean): boolean {
  const r = app.session.resume;
  if (!r) return false;
  if (r.ticks <= 0) { endResume(app); return false; }
  show(app, r.ticks-- / localTicks(app), sinks, still);
  return true;
}

/** One tick of an online match after the protocol had its turn: true while the countdown holds both sides. */
export function holdsOnline(app: AppState, sinks: Pick<EffectSinks, 'countdownSound'>, still: boolean): boolean {
  const o = app.session.online, left = o.phase === 'playing' ? o.control?.resumeLeft ?? 0 : 0;
  if (left > 0) show(app, left / RESUME_COUNTDOWN_MS, sinks, still);
  else if (app.session.resume) endResume(app);
  return left > 0;
}

/** Whose Resume started the countdown of an online match, and since when. `way`: on the host, how long a message of the guest takes. */
export interface Counting { side: Side; from: number; way: number }

/** Milliseconds left of the countdown the protocol state holds; 0 = none. */
export const countdownLeft = (s: Pick<PauseState, 'counting'>, now: number): number => s.counting ? Math.max(0, s.counting.from + RESUME_COUNTDOWN_MS - now) : 0;

/**
 * `side` ended its pause. If it was the last one, the match stands for the countdown. That is pause time of this player, so nobody buys
 * time with short pauses: without that much allowance left there is none. The host counts it into the account, the guest into its own
 * measure. A pause that ended without a link (`restoring`) starts none.
 */
export function startCount(s: PauseState, side: Side, env: PauseEnv): void {
  if (env.counts && !s.restoring && s.accounts.every(a => !a.reason) && s.accounts[side].used + RESUME_COUNTDOWN_MS <= PAUSE_BUDGET_MS) s.counting = { side, from: env.now, way: 0 };
}
/**
 * Over or interrupted: only the time it ran counts. `by`: whose message ended it. That of the guest was one way old on the host, and
 * without this the host would count more than the guest, which then refuses the end of its allowance.
 */
export function stopCount(s: PauseState, now: number, by: Side = 0): void {
  const k = s.counting;
  if (!k) return;
  const ms = Math.min(RESUME_COUNTDOWN_MS, Math.max(0, now - k.from - (by ? k.way : 0)));
  s.counting = null;
  if (s.side === 0) s.accounts[k.side].used += ms; else if (k.side === 1) s.ownUsed += ms;
}
