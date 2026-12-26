import { audioCtx, busOut, gestureSeen, type Bus } from './context';
import { recording, type Recording, type RecordingName } from './recordings';

/** Where and when a sound plays; the game passes its context and effects bus, a measurement an offline one. */
export interface Stage { ctx: BaseAudioContext; out: AudioNode; at: number }

export interface Shot {
  /** Decibels. */
  gain?: number;
  /** Speed and pitch; 2 is an octave up. */
  rate?: number;
  /** Cartoon bend: the pitch starts at `rate * bend` and settles at `rate` within `bendTime` seconds. */
  bend?: number;
  bendTime?: number;
  lowpass?: number;
  /** Seconds after which the sound fades out: over a quarter of a second, or over `fade` seconds as a crowd dies down (#2916). */
  cut?: number;
  fade?: number;
}

export const db = (value: number): number => 10 ** (value / 20);

/** The slow fade: level at first, then ever softer, and flat again at zero, so neither end is heard. */
const DIE_DOWN = Array.from({ length: 65 }, (_, i) => Math.cos(i / 64 * Math.PI / 2) ** 2);

/** Plays one recording. Returns its source, so the caller can end it early. */
export function shot({ ctx, out, at }: Stage, { buffer, start }: Recording, { gain = 0, rate = 1, bend = 1, bendTime = 0.06, lowpass, cut, fade }: Shot): AudioBufferSourceNode {
  const source = ctx.createBufferSource(), level = ctx.createGain();
  source.buffer = buffer;
  source.playbackRate.setValueAtTime(rate * bend, at);
  if (bend !== 1) source.playbackRate.exponentialRampToValueAtTime(rate, at + bendTime);
  level.gain.setValueAtTime(db(gain), at);
  if (cut !== undefined && fade) level.gain.setValueCurveAtTime(Float32Array.from(DIE_DOWN, v => v * db(gain)), at + cut, fade);
  else if (cut !== undefined) { level.gain.setValueAtTime(db(gain), at + cut); level.gain.exponentialRampToValueAtTime(0.0001, at + cut + 0.25); }
  if (lowpass) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = lowpass; filter.Q.value = 0.5;
    source.connect(filter).connect(level);
  } else source.connect(level);
  level.connect(out);
  source.start(at, start);
  if (cut !== undefined) source.stop(at + cut + (fade ?? 0.25) + 0.01);
  return source;
}

/**
 * Plays recorded sounds (#2877) now; false when one of the recordings is not loaded, so the caller plays the synthetic one.
 * Before the first gesture and in a hidden tab the sound is dropped: a suspended context would keep it and play it later.
 */
export function recorded(names: readonly RecordingName[], play: (stage: Stage) => void, bus: Bus = 'fx'): boolean {
  if (!names.every(recording)) return false;
  const ctx = gestureSeen() && !(typeof document !== 'undefined' && document.hidden) ? audioCtx() : null;
  if (ctx) play({ ctx, out: busOut(ctx, bus), at: ctx.currentTime });
  return true;
}
