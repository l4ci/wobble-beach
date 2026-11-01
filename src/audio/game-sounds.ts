import type { Side } from '../sim/types';
import { audioCtx, beep, noiseBurst } from './context';
import { jingle, refWhistle, thump } from './sfx';

/** Event-named sounds for the game layer; pitch, length and waveform live here only. */
export const gameSounds = {
  hitSound(idx: Side, smash: boolean): void {
    if (!smash) { thump(idx === 0 ? 240 : 200); return; }
    thump(idx === 0 ? 200 : 170);
    const ac = audioCtx(); if (ac) noiseBurst(ac, ac.currentTime, 0.09, 900, 0.6, 0.22);
  },
  wallSound(): void { beep(220, 0.04, 'sine'); },
  netSound(): void { beep(300, 0.05, 'sine'); },
  pointSound(): void { const ac = audioCtx(); if (ac) refWhistle(ac, ac.currentTime, 0.8, 0.18); },
  matchEndSound(): void { jingle(); },
  countdownSound(): void { beep(660, 0.08, 'triangle', 0.1); },
  serveSound(): void { beep(990, 0.18, 'triangle', 0.12); },
};
