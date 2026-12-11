import type { Side } from '../sim/types';
import type { PointSoundStyle } from '../config/types';
import { audioCtx, beep, knock, noiseBurst, tone } from './context';
import { createHitVoice } from './hit-voice';
import { jingle, refWhistle, thump } from './sfx';

const hitVoice = createHitVoice();
const BELL_HZ = 880;
const BUBUP_HZ = [392, 587] as const;                    // G4 → D5, rising
const BUBUP_TRIPLET_HZ = [392, 494, 587] as const;       // G4 → B4 → D5, rising
const bell = (ac: AudioContext, t0: number, f: number): void => tone(ac, t0, 'sine', f, f, 0.45, 0.14);
const bubup = (ac: AudioContext, t0: number, f: number): void => tone(ac, t0, 'triangle', f, f, 0.14, 0.14);

/** Event-named sounds for the game layer; pitch, length and waveform live here only. */
export const gameSounds = {
  hitSound(idx: Side, smash: boolean, speed = 13.2): void {
    const voice = hitVoice(speed);
    const gain = voice.gain * (smash ? 1 : .7);
    thump((smash ? (idx === 0 ? 200 : 170) : (idx === 0 ? 240 : 200)) * voice.pitch, { gain, variant: voice.variant });
    const ac = audioCtx(); if (ac) noiseBurst(ac, ac.currentTime, 0.09, 900 * voice.pitch, 0.6, (smash ? 0.22 : 0.10) * gain);
  },
  /** Rubber bounce. */
  wallSound(): void {
    const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
    knock(ac, t0, 'sine', 170, 290, 0.13, 0.26); noiseBurst(ac, t0, 0.03, 2000, 1, 0.06);
  },
  /** Mesh swish. */
  netSound(): void {
    const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
    noiseBurst(ac, t0, 0.14, 2400, 1.4, 0.2); knock(ac, t0, 'sine', 160, 110, 0.08, 0.18);
  },
  /** Per point, in the chosen style (default: referee whistle). */
  pointSound(style: PointSoundStyle = 'whistle'): void {
    const ac = audioCtx(); if (!ac) return;
    const t0 = ac.currentTime;
    if (style === 'bell') bell(ac, t0, BELL_HZ);
    else if (style === 'bubup') { bubup(ac, t0, BUBUP_HZ[0]); bubup(ac, t0 + 0.13, BUBUP_HZ[1]); }
    else refWhistle(ac, t0, 0.5, 0.12);
  },
  /** Set/match end: the same style as the point sound, as a triplet (whistle: the three-whistle jingle). */
  matchEndSound(style: PointSoundStyle = 'whistle'): void {
    if (style === 'whistle') { jingle(); return; }
    const ac = audioCtx(); if (!ac) return;
    const t0 = ac.currentTime;
    if (style === 'bell') for (let i = 0; i < 3; i++) bell(ac, t0 + i * 0.28, BELL_HZ);
    else BUBUP_TRIPLET_HZ.forEach((f, i) => bubup(ac, t0 + i * 0.16, f));
  },
  countdownSound(): void { beep(660, 0.08, 'triangle', 0.1); },
  serveSound(): void { beep(990, 0.18, 'triangle', 0.12); },
};
