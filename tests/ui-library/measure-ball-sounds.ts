import { createBallSounds, type Stage } from '../../src/audio/ball-sounds';
import { limited } from '../../src/audio/context';
import { createHitVoice } from '../../src/audio/hit-voice';

/**
 * Renders the production ball and player sounds offline and measures them (#2877). Loudness is the loudest 400 ms with the
 * K weighting of ITU-R BS.1770, the mean of four renders with different takes: the method behind the approved preview (#2875).
 */
const RATE = 48000, AT = 0.5;
type Play = (sounds: ReturnType<typeof createBallSounds>, stage: Stage, voice: ReturnType<typeof createHitVoice>) => void;
const hit = (speed: number, smash = false, side: 0 | 1 = 0): Play => (s, stage, voice) => s.hit(stage, side, smash, speed, voice(speed));
const PLAYS: Record<string, Play> = {
  hitSoft: hit(4), hitNormal: hit(13.2), hitHard: hit(24), smash: hit(20, true), smashHard: hit(24, true),
  net: (s, stage) => s.net(stage), wall: (s, stage) => s.wall(stage), sand: (s, stage) => s.sand(stage),
  jump: (s, stage) => s.jump(stage, 0), land: (s, stage) => s.land(stage, 0),
  together: (s, stage, voice) => { hit(24, true)(s, stage, voice); s.net(stage); s.land(stage, 1); },
};

/** Channel 0 is the sound as it plays, channel 1 the same through the K weighting. */
async function render(play: Play, seed: number): Promise<{ peak: number; weighted: Float32Array }> {
  const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ctx = new OfflineAudioContext(2, 1.6 * RATE, RATE), out = ctx.createGain(), merge = ctx.createChannelMerger(2);
  const end = ctx.createGain();   // what reaches the speaker, behind the limit of the effects bus
  out.connect(limited(ctx, end));
  end.connect(merge, 0, 0);
  end.connect(ctx.createIIRFilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]))
    .connect(ctx.createIIRFilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621])).connect(merge, 0, 1);
  merge.connect(ctx.destination);
  play(createBallSounds(rand), { ctx, out, at: AT }, createHitVoice(rand));
  const buffer = await ctx.startRendering();
  return { peak: buffer.getChannelData(0).reduce((max, v) => Math.max(max, Math.abs(v)), 0), weighted: buffer.getChannelData(1) };
}

function momentary(x: Float32Array): number {
  const window = 0.4 * RATE;
  let sum = 0, loudest = 0;
  for (let i = 0; i < x.length; i++) {
    sum += x[i]! ** 2 - (i >= window ? x[i - window]! ** 2 : 0);
    loudest = Math.max(loudest, sum);
  }
  return -0.691 + 10 * Math.log10(loudest / window);
}

export async function loudness(name: string): Promise<number> {
  let total = 0;
  for (const seed of [1, 2, 3, 4]) total += momentary((await render(PLAYS[name]!, seed)).weighted);
  return total / 4;
}

/** The highest peak of `count` renders, each with its own takes, pitch and level steps. 1 is full scale. */
export async function highestPeak(name: string, count: number): Promise<number> {
  let peak = 0;
  for (let i = 0; i < count; i++) peak = Math.max(peak, (await render(PLAYS[name]!, 1 + i * 7919)).peak);
  return peak;
}

Object.assign(window, { ballSounds: { loudness, highestPeak } });
