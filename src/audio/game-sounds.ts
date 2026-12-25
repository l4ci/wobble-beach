import type { Side } from '../sim/types';
import type { PointSoundStyle } from '../config/types';
import { createBallSounds, type Stage } from './ball-sounds';
import { audioCtx, audioOut, beep, gestureSeen, knock, noiseBurst, tone } from './context';
import { createHitVoice } from './hit-voice';
import { recording, type RecordingName } from './recordings';
import { jingle, refWhistle, thump } from './sfx';

const hitVoice = createHitVoice();
const ball = createBallSounds();
const BELL_HZ = 880;
const BUBUP_HZ = [392, 587] as const;                    // G4 → D5, rising
const BUBUP_TRIPLET_HZ = [392, 494, 587] as const;       // G4 → B4 → D5, rising
const bell = (ac: AudioContext, t0: number, f: number): void => tone(ac, t0, 'sine', f, f, 0.45, 0.14);
const bubup = (ac: AudioContext, t0: number, f: number): void => tone(ac, t0, 'triangle', f, f, 0.14, 0.14);

/**
 * Plays a recorded sound (#2877) now; false when its recording is not loaded, so the caller plays the synthetic one. Before
 * the first gesture and in a hidden tab the sound is dropped: a suspended context would keep it and play it later.
 */
function recorded(name: RecordingName, play: (stage: Stage) => void): boolean {
  if (!recording(name)) return false;
  const ctx = gestureSeen() && !(typeof document !== 'undefined' && document.hidden) ? audioCtx() : null;
  if (ctx) play({ ctx, out: audioOut(ctx), at: ctx.currentTime });
  return true;
}

/** Event-named sounds for the game layer; pitch, length and waveform live here only. */
export const gameSounds = {
  hitSound(idx: Side, smash: boolean, speed = 13.2): void {
    const voice = hitVoice(speed);
    if (recorded(smash ? 'smash' : 'hit', stage => ball.hit(stage, idx, smash, speed, voice))) return;
    const gain = voice.gain * (smash ? 1 : .7);
    thump((smash ? (idx === 0 ? 200 : 170) : (idx === 0 ? 240 : 200)) * voice.pitch, { gain, variant: voice.variant });
    const ac = audioCtx(); if (ac) noiseBurst(ac, ac.currentTime, 0.09, 900 * voice.pitch, 0.6, (smash ? 0.22 : 0.10) * gain);
  },
  /** Rubber bounce. */
  wallSound(): void {
    if (recorded('wall', ball.wall)) return;
    const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
    knock(ac, t0, 'sine', 170, 290, 0.13, 0.26); noiseBurst(ac, t0, 0.03, 2000, 1, 0.06);
  },
  /** Mesh swish. */
  netSound(): void {
    if (recorded('net', ball.net)) return;
    const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
    noiseBurst(ac, t0, 0.14, 2400, 1.4, 0.2); knock(ac, t0, 'sine', 160, 110, 0.08, 0.18);
  },
  /** The ball lands in the sand; silent without its recording, like the jump and the landing. */
  sandSound(): void { recorded('sand', ball.sand); },
  jumpSound(idx: Side): void { recorded('jump', stage => ball.jump(stage, idx)); },
  landSound(idx: Side): void { recorded('land', stage => ball.land(stage, idx)); },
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
