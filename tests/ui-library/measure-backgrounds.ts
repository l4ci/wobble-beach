import { createAmbience, BEDS } from '../../src/audio/ambience';
import { unlockAudio } from '../../src/audio/context';
import { fetchRecording } from '../../src/audio/recordings';
import type { Arena } from '../../src/config/arenas';

/**
 * Renders one arena background (#2880) through the game's own player, output and limit: the page gives the game an offline
 * context instead of a speaker. Loudness has the K weighting of ITU-R BS.1770, as behind the approved preview (#2875).
 */
const RATE = 48000, SECONDS = 34, WINDOW = 0.05 * RATE;

function biquad(x: Float32Array, b: readonly number[], a: readonly number[]): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!, o = b[0]! * v + b[1]! * x1 + b[2]! * x2 - a[0]! * y1 - a[1]! * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o;
  }
  return y;
}
const power = (x: Float32Array, from: number, to: number): number => { let sum = 0; for (let i = from; i < to; i++) sum += x[i]! ** 2; return sum / (to - from); };

export async function measure(id: Arena) {
  const ctx = new OfflineAudioContext(1, SECONDS * RATE, RATE);
  Object.assign(window, { AudioContext: function() { return ctx; } });
  let files = 0;
  const player = createAmbience({ fetchBytes: url => { files++; return fetchRecording(url); } });
  unlockAudio(); player.want(BEDS[id]);
  while (!player.loopOf(id)) await new Promise(r => setTimeout(r, 10));
  const { start, loopStart, loopEnd } = player.loopOf(id)!, x = (await ctx.startRendering()).getChannelData(0);
  const weighted = biquad(biquad(x, [1.53512485958697, -2.69169618940638, 1.19839281085285], [-1.69065929318241, 0.73248077421585]), [1, -2, 1], [-1.99004745483398, 0.99007225036621]);
  const seams = [loopEnd - start, loopEnd - start + loopEnd - loopStart].map(t => Math.round(t * RATE));
  const nearSeam = (i: number): boolean => seams.some(s => Math.abs(i - s) < WINDOW);
  // A click is a step between two samples that is larger than any other step; a gap is a 50 ms window that is quieter than any other.
  let step = 0, seamStep = 0, quiet = Infinity;
  for (let i = RATE; i < x.length; i++) {
    const d = Math.abs(x[i]! - x[i - 1]!);
    if (seams.some(s => Math.abs(i - s) < 240)) seamStep = Math.max(seamStep, d); else step = Math.max(step, d);
  }
  for (let i = RATE; i + WINDOW <= x.length; i += WINDOW / 2) if (!nearSeam(i)) quiet = Math.min(quiet, power(x, i, i + WINDOW));
  const seamQuiet = Math.min(...seams.map(s => power(x, s - WINDOW / 2, s + WINDOW / 2)));
  return {
    files, loop: loopEnd - loopStart, loudness: -0.691 + 10 * Math.log10(power(weighted, RATE, x.length)),
    click: seamStep / step, gap: 10 * Math.log10(seamQuiet / quiet), peak: x.reduce((max, v) => Math.max(max, Math.abs(v)), 0),
  };
}
Object.assign(window, { measureBackground: measure });
