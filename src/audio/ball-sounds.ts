import type { Side } from '../sim/types';
import type { HitVoice } from './hit-voice';
import { recording, type Recording, type RecordingName } from './recordings';

/** Where and when a sound plays; the game passes its context and effects bus, a measurement an offline one. */
export interface Stage { ctx: BaseAudioContext; out: AudioNode; at: number }

/** One correction per moment in dB, measured against the synthetic sounds and approved by ear (#2875). */
const LEVEL: Record<RecordingName, number> = { hit: -3.1, smash: -0.2, net: -12.8, wall: -7.7, sand: -17.5, jump: -20.3, land: -20.9 };

interface Shot {
  /** Decibels. */
  gain?: number;
  /** Speed and pitch; 2 is an octave up. */
  rate?: number;
  /** Cartoon bend: the pitch starts at `rate * bend` and settles at `rate` within `bendTime` seconds. */
  bend?: number;
  bendTime?: number;
  lowpass?: number;
}

const db = (value: number): number => 10 ** (value / 20);

function shot({ ctx, out, at }: Stage, { buffer, start }: Recording, { gain = 0, rate = 1, bend = 1, bendTime = 0.06, lowpass }: Shot): void {
  const source = ctx.createBufferSource(), level = ctx.createGain();
  source.buffer = buffer;
  source.playbackRate.setValueAtTime(rate * bend, at);
  if (bend !== 1) source.playbackRate.exponentialRampToValueAtTime(rate, at + bendTime);
  level.gain.setValueAtTime(db(gain), at);
  if (lowpass) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = lowpass; filter.Q.value = 0.5;
    source.connect(filter).connect(level);
  } else source.connect(level);
  level.connect(out);
  source.start(at, start);
}

/** The cartoon layer under a recording: a soft tone that bends through `notes` like rubber. */
function rubber({ ctx, out }: Stage, at: number, notes: readonly number[], length: number, gain: number): void {
  const osc = ctx.createOscillator(), level = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(notes[0]!, at);
  notes.slice(1).forEach((f, i) => osc.frequency.exponentialRampToValueAtTime(f, at + length * (i + 1) / (notes.length - 1)));
  level.gain.setValueAtTime(0.0001, at);
  level.gain.exponentialRampToValueAtTime(db(gain), at + 0.006);
  level.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(level).connect(out);
  osc.start(at); osc.stop(at + length + 0.01);
}

/**
 * Ball and player sounds (#2877): a recording gives the attack, code adds a small pitch bend and a rubber tone. Call one
 * only when its `recording` is loaded. `rand` is audio-local, never the match Rng.
 */
export function createBallSounds(rand: () => number = () => Math.random()) {
  const last = new Map<RecordingName, number>();
  /** Never the same take twice in a row. */
  const pick = (name: RecordingName): Recording => {
    const takes = recording(name)!;
    const before = last.get(name), step = Math.floor(rand() * (takes.length - 1));
    const next = before === undefined ? step : (before + 1 + step) % takes.length;
    last.set(name, next);
    return takes[next]!;
  };
  /** A small random step around 1, for pitch. */
  const vary = (amount: number): number => 1 + (rand() * 2 - 1) * amount;
  const sidePitch = (side: Side): number => side ? 0.93 : 1.03;

  return {
    /** Speed drives level and pitch through `voice`, and here also the brightness and the size of the bend. */
    hit(stage: Stage, side: Side, smash: boolean, speed: number, voice: HitVoice): void {
      const name = smash ? 'smash' : 'hit', take = pick(name);
      const u = Math.min(1, speed / 24), pitch = voice.pitch * sidePitch(side), gain = 20 * Math.log10(voice.gain) + LEVEL[name];
      if (smash) {
        shot(stage, take, { gain, rate: pitch, bend: 1.18, bendTime: 0.05 });
        rubber(stage, stage.at + 0.004, [330 * pitch, 150 * pitch, 95 * pitch], 0.17, gain - 13);
      } else {
        shot(stage, take, { gain, rate: pitch, bend: 1 + 0.12 * u, bendTime: 0.04, lowpass: 1100 * 2 ** (3.4 * u) });
        rubber(stage, stage.at + 0.004, [165 * pitch, (210 + 130 * u) * pitch, 190 * pitch], 0.1 + 0.03 * u, gain - 16);
      }
    },
    net(stage: Stage): void {
      shot(stage, pick('net'), { gain: LEVEL.net, rate: vary(0.08) });
      rubber(stage, stage.at + 0.01, [150, 118, 140, 112], 0.2, LEVEL.net - 17);
    },
    wall(stage: Stage): void {
      const p = vary(0.05);
      shot(stage, pick('wall'), { gain: LEVEL.wall, rate: p, bend: 0.85, bendTime: 0.05 });
      rubber(stage, stage.at + 0.004, [170 * p, 330 * p, 270 * p], 0.15, LEVEL.wall - 11);
    },
    sand(stage: Stage): void {
      shot(stage, pick('sand'), { gain: LEVEL.sand, rate: vary(0.06) });
    },
    jump(stage: Stage, side: Side): void {
      const p = vary(0.06) * sidePitch(side);
      shot(stage, pick('jump'), { gain: LEVEL.jump, rate: p });
      rubber(stage, stage.at + 0.01, [150 * p, 300 * p], 0.09, LEVEL.jump - 17);
    },
    land(stage: Stage, side: Side): void {
      shot(stage, pick('land'), { gain: LEVEL.land, rate: vary(0.07) * sidePitch(side), bend: 1.1 });
    },
  };
}
