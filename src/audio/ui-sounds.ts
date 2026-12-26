import { audio, audioCtx, busOut, gestureSeen, knock, tone } from './context';
import { playMenuSound } from './menu-sounds';

/** Menu feedback sounds (#2299). Rewards, level-ups and match sounds are not UI sounds. */
export type UiSound = 'tap' | 'tab' | 'open' | 'close' | 'equip' | 'purchase' | 'error';
export const UI_SOUNDS: readonly UiSound[] = ['tap', 'tab', 'open', 'close', 'equip', 'purchase', 'error'];

/**
 * One action plays one sound: a buy button press is also a button press, so within one task the strongest request wins.
 * Open and close outrank a tab and a tap, the outcome of an action (equip, purchase, error) outranks the panel it changes.
 */
const PRIORITY: Record<UiSound, number> = { tap: 0, tab: 1, open: 2, close: 2, equip: 3, purchase: 4, error: 5 };

/**
 * Synthetic recipes, for a press before the recordings (`menu-sounds.ts`) are loaded. Every UI sound stays well under a ball hit (peak 0.04 against the hit's 0.13 at serve speed) and short:
 * taps under 150 ms, confirmations under 250 ms. Open and close are one rising and one falling sweep over the same
 * notes, timed to the panel's 200 ms opening and 150 ms closing.
 */
export const UI_RECIPES: Record<UiSound, (ac: AudioContext, t0: number, out: AudioNode) => void> = {
  tap(ac, t0, out) { knock(ac, t0, 'sine', 950, 620, 0.05, 0.04, out); },
  tab(ac, t0, out) { knock(ac, t0, 'triangle', 1250, 1050, 0.06, 0.035, out); },
  open(ac, t0, out) { tone(ac, t0, 'sine', 440, 660, 0.16, 0.035, undefined, out); },
  close(ac, t0, out) { tone(ac, t0, 'sine', 660, 440, 0.12, 0.03, undefined, out); },
  equip(ac, t0, out) { tone(ac, t0, 'triangle', 660, 660, 0.07, 0.035, undefined, out); tone(ac, t0 + 0.06, 'triangle', 990, 990, 0.09, 0.035, undefined, out); },
  purchase(ac, t0, out) { tone(ac, t0, 'triangle', 988, 988, 0.06, 0.035, undefined, out); tone(ac, t0 + 0.06, 'triangle', 1319, 1319, 0.15, 0.04, undefined, out); },
  error(ac, t0, out) { tone(ac, t0, 'triangle', 233, 208, 0.09, 0.04, 1200, out); tone(ac, t0 + 0.11, 'triangle', 208, 185, 0.1, 0.04, 1200, out); },
};

let pending: UiSound | null = null;
/** A screen Back walks history: the panel closes in the popstate task, after the tap of the Back button. */
let holdTimer: ReturnType<typeof setTimeout> | null = null;
/** How long a held sound waits for its history step before it plays anyway. */
const HOLD_MAX_MS = 250;

/** Plays one UI sound at once on the UI bus, without merging; the UI library's sound page uses it. */
export function playUiSound(kind: UiSound): void {
  const ac = audioCtx(); if (!ac) return;
  const stage = { ctx: ac, out: busOut(ac, 'ui'), at: ac.currentTime };
  if (!playMenuSound(kind, stage)) UI_RECIPES[kind](ac, stage.at, stage.out);
}

function flush(): void {
  if (holdTimer !== null) return;
  const kind = pending; pending = null;
  if (kind) playUiSound(kind);
}

/**
 * Asks for a UI sound. Silent before the first gesture (the context could not play it yet, and a sound kept for later would
 * sound stale), while muted and at UI volume zero. Requests of one task are merged and play once, after it; a hold
 * stretches that merge over a history step, so a Back press plays its close, not a tap and then a close.
 */
export function uiSound(kind: UiSound): void {
  if (audio.muted || audio.uiVolume === 0 || !gestureSeen() || (quiet !== null && kind !== 'error')) return;
  if (pending === null) setTimeout(flush, 0);
  if (pending === null || PRIORITY[kind] > PRIORITY[pending]) pending = kind;
}

/** True for a short while after a reward sound was asked for: the press that caused it plays no UI sound of its own. */
let quiet: ReturnType<typeof setTimeout> | null = null;
/**
 * How long a reward keeps the UI sounds quiet. A press's sounds come in more than one task (the skip on `pointerdown`,
 * the tap on `click`), so dropping the queued sound alone would let the later tap play after the reward.
 */
const QUIET_MS = 300;
/** A reward sound (#2300) is the outcome of the press that caused it: one press, one sound. Never silences an error. */
export function quietUiSounds(): void {
  if (pending !== 'error') pending = null;
  if (quiet !== null) clearTimeout(quiet);
  quiet = setTimeout(() => { quiet = null; }, QUIET_MS);
}

/** A history step is on its way (screen Back): queued sounds wait for it, at most `HOLD_MAX_MS`, and merge with its sounds. */
export function holdUiSounds(): void {
  if (holdTimer !== null) clearTimeout(holdTimer);
  holdTimer = setTimeout(releaseUiSounds, HOLD_MAX_MS);
}

/** The history step landed: the merged sound plays after this task. */
export function releaseUiSounds(): void {
  if (holdTimer === null) return;
  clearTimeout(holdTimer); holdTimer = null;
  setTimeout(flush, 0);
}
