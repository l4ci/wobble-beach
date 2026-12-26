import { audio, audioCtx, busOut, gestureSeen, tone } from './context';
import { menuSoundLoaded, playMenuSound } from './menu-sounds';
import { quietUiSounds } from './ui-sounds';

/** Reward sounds (#2300), from the smallest to the biggest reward: length and weight rise in this order. */
export type RewardSound = 'gold' | 'quest' | 'levelUp' | 'item' | 'tournament';
export const REWARD_SOUNDS: readonly RewardSound[] = ['gold', 'quest', 'levelUp', 'item', 'tournament'];

type Recipe = (ac: AudioContext, t0: number, out: AudioNode) => void;
/** Notes of one voice type: `[frequency, start, length]`, all at one volume. */
const notes = (ac: AudioContext, t0: number, out: AudioNode, type: OscillatorType, vol: number, list: readonly (readonly [number, number, number])[], lp?: number): void => {
  for (const [f, at, dur] of list) tone(ac, t0 + at, type, f, f, dur, vol, lp, out);
};

/**
 * Synthetic recipes. Gold and level-up play recordings (`menu-sounds.ts`) once these are loaded. Each peaks under half a ball hit at serve speed and
 * above the UI taps. Gold is a two-note coin blip short enough to repeat; quest a three-note rise; level-up a filtered
 * square arpeggio over a bass note; item a sparkle run into a held chord; tournament win a fanfare with a held chord and bass.
 */
export const REWARD_RECIPES: Record<RewardSound, Recipe> = {
  gold(ac, t0, out) { notes(ac, t0, out, 'sine', 0.04, [[1568, 0, 0.05], [2093, 0.05, 0.11]]); },
  quest(ac, t0, out) { notes(ac, t0, out, 'triangle', 0.04, [[1047, 0, 0.1], [1319, 0.08, 0.1], [1568, 0.16, 0.2]]); },
  levelUp(ac, t0, out) {
    notes(ac, t0, out, 'square', 0.03, [[523, 0, 0.1], [659, 0.09, 0.1], [784, 0.18, 0.1], [1047, 0.27, 0.38]], 2400);
    notes(ac, t0, out, 'sine', 0.045, [[262, 0.27, 0.38]]);
  },
  item(ac, t0, out) {
    notes(ac, t0, out, 'triangle', 0.035, [[1568, 0, 0.08], [1976, 0.05, 0.08], [2349, 0.1, 0.08], [3136, 0.15, 0.08]]);
    notes(ac, t0, out, 'sine', 0.03, [[784, 0.2, 0.65], [988, 0.2, 0.65], [1175, 0.2, 0.65]]);
  },
  tournament(ac, t0, out) {
    notes(ac, t0, out, 'square', 0.035, [[392, 0, 0.1], [392, 0.12, 0.1], [392, 0.24, 0.1], [523, 0.36, 0.9]], 2000);
    notes(ac, t0, out, 'sine', 0.03, [[659, 0.36, 0.9], [784, 0.36, 0.9]]);
    notes(ac, t0, out, 'triangle', 0.05, [[131, 0.36, 0.9]]);
  },
};
/** Seconds from the start to the last voice's stop (`tone` stops 20 ms after its length). */
export const REWARD_LENGTH: Record<RewardSound, number> = { gold: 0.18, quest: 0.38, levelUp: 0.67, item: 0.87, tournament: 1.28 };

/** Seconds until a recorded sound has faded at least 30 dB below its loudest moment; its faint tail may run under the next reward. */
export const RECORDED_LENGTH = { gold: 0.25, levelUp: 0.75 } as const;
const hasRecording = (kind: RewardSound): kind is keyof typeof RECORDED_LENGTH => kind in RECORDED_LENGTH;
/** How long the queue waits after the start of a reward. */
export const rewardLength = (kind: RewardSound): number => hasRecording(kind) && menuSoundLoaded(kind) ? RECORDED_LENGTH[kind] : REWARD_LENGTH[kind];

const RANK = (kind: RewardSound): number => REWARD_SOUNDS.indexOf(kind);
/** The reward that plays next: the biggest one asked for since the last sound started. */
let pending: RewardSound | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
/** Context time at which the last reward sound ends. */
let busyUntil = 0;
/** The queue wakes this long before a playing reward ends and starts the next one exactly at that end. */
const LEAD_S = 0.05;

function start(kind: RewardSound, ac: AudioContext, at: number): void {
  const out = busOut(ac, 'ui');
  if (!hasRecording(kind) || !playMenuSound(kind, { ctx: ac, out, at })) REWARD_RECIPES[kind](ac, at, out);
}

/** Plays one reward sound at once on the UI bus, without the queue; the UI library's sound page uses it. */
export function playRewardSound(kind: RewardSound): void {
  const ac = audioCtx(); if (!ac) return;
  start(kind, ac, ac.currentTime);
}

function flush(woken = false): void {
  timer = null;
  const kind = pending, ac = kind && audio.uiVolume > 0 ? audioCtx() : null;
  if (!kind || !ac) { pending = null; return; }
  const wait = busyUntil - ac.currentTime;
  // Another reward still plays: wait for its end; rewards asked for meanwhile merge into this one.
  if (!woken && wait > LEAD_S) { timer = setTimeout(() => flush(true), (wait - LEAD_S) * 1000); return; }
  pending = null;
  const t0 = Math.max(ac.currentTime, busyUntil);
  start(kind, ac, t0);
  busyUntil = t0 + rewardLength(kind);
}

/**
 * Asks for a reward sound on the UI volume and mute (#2299): silent before the first gesture, while muted and at UI volume zero.
 * Rewards of one task play as one, the biggest. A reward that lands while another plays waits for its end; everything that
 * lands meanwhile merges into that one waiting sound, so a burst never overlaps into noise. A reward is the outcome of the
 * press that caused it, so it replaces that press's UI sounds, also those of its later tasks (the `click` after a skipping `pointerdown`).
 */
export function rewardSound(kind: RewardSound): void {
  if (audio.muted || audio.uiVolume === 0 || !gestureSeen()) return;
  quietUiSounds();
  if (pending === null || RANK(kind) > RANK(pending)) pending = kind;
  if (timer === null) timer = setTimeout(flush, 0);
}
