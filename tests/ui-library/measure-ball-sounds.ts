import { createBallSounds } from '../../src/audio/ball-sounds';
import type { Stage } from '../../src/audio/recorded';
import { limited } from '../../src/audio/context';
import { scheduleCrowd, type CrowdMoment } from '../../src/audio/crowd';
import { createHitVoice } from '../../src/audio/hit-voice';
import { createMatchSounds, type End } from '../../src/audio/match-sounds';
import { playMenuSound, type MenuSound } from '../../src/audio/menu-sounds';
import { REWARD_RECIPES, type RewardSound } from '../../src/audio/reward-sounds';

/**
 * Renders the production sounds offline and measures them (#2877, #2878, #2879). Loudness is the loudest 400 ms with the
 * K weighting of ITU-R BS.1770, the mean of four renders with different takes: the method behind the approved preview (#2875).
 */
const RATE = 48000, AT = 0.5;
type Play = (sounds: ReturnType<typeof createBallSounds>, stage: Stage, voice: ReturnType<typeof createHitVoice>, rand: () => number) => void;
const hit = (speed: number, smash = false, side: 0 | 1 = 0): Play => (s, stage, voice) => s.hit(stage, side, smash, speed, voice(speed));
const crowd = (moment: CrowdMoment, big = false): Play => (_s, stage, _voice, rand) => { scheduleCrowd(stage, moment, big, rand); };
const match = (moment: 'serve' | 'point' | End): Play => (_s, stage, _voice, rand) => createMatchSounds(rand)[moment](stage);
const menu = (kind: MenuSound): Play => (_s, stage, _voice, rand) => { if (!playMenuSound(kind, stage, rand)) throw new Error(`${kind} is not loaded`); };
const tones = (kind: RewardSound): Play => (_s, { ctx, out, at }) => REWARD_RECIPES[kind](ctx as AudioContext, at, out);
const all = (...plays: Play[]): Play => (...args) => { for (const play of plays) play(...args); };
const PLAYS: Record<string, Play> = {
  hitSoft: hit(4), hitNormal: hit(13.2), hitHard: hit(24), smash: hit(20, true), smashHard: hit(24, true),
  net: (s, stage) => s.net(stage), wall: (s, stage) => s.wall(stage), sand: (s, stage) => s.sand(stage),
  jump: (s, stage) => s.jump(stage, 0), land: (s, stage) => s.land(stage, 0),
  together: (s, stage, voice, rand) => { hit(24, true)(s, stage, voice, rand); s.net(stage); s.land(stage, 1); },
  countdown: (_s, stage, _voice, rand) => createMatchSounds(rand).countdown(stage, 2), serve: match('serve'), point: match('point'), setEnd: match('set'), matchWon: match('won'), matchLost: match('lost'),
  crowdPoint: crowd('point'), crowdPointBig: crowd('point', true), crowdWon: crowd('won'), crowdWonBig: crowd('won', true), crowdLost: crowd('lost'), crowdMatchPoint: crowd('matchPoint'),
  tap: menu('tap'), tab: menu('tab'), open: menu('open'), close: menu('close'), equip: menu('equip'), purchase: menu('purchase'), error: menu('error'),
  gold: menu('gold'), levelUp: menu('levelUp'), quest: tones('quest'), item: tones('item'), tournament: tones('tournament'),
  wonAtOnce: (s, stage, voice, rand) => all(hit(24, true), match('won'), crowd('won', true))(s, stage, voice, rand),
};

/** Channel 0 is the sound as it plays, channel 1 the same through the K weighting. */
async function render(name: string, seed: number): Promise<{ peak: number; weighted: Float32Array }> {
  const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ctx = new OfflineAudioContext(2, (/crowd|won|end|lost/i.test(name) ? 6 : 1.6) * RATE, RATE), out = ctx.createGain(), merge = ctx.createChannelMerger(2);
  const end = ctx.createGain();   // what reaches the speaker, behind the limit of the effects bus
  out.connect(limited(ctx, end));
  end.connect(merge, 0, 0);
  end.connect(ctx.createIIRFilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]))
    .connect(ctx.createIIRFilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621])).connect(merge, 0, 1);
  merge.connect(ctx.destination);
  PLAYS[name]!(createBallSounds(rand), { ctx, out, at: AT }, createHitVoice(rand), rand);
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
  for (const seed of [1, 2, 3, 4]) total += momentary((await render(name, seed)).weighted);
  return total / 4;
}

/** The highest peak of `count` renders, each with its own takes, pitch and level steps. 1 is full scale. */
export async function highestPeak(name: string, count: number): Promise<number> {
  let peak = 0;
  for (let i = 0; i < count; i++) peak = Math.max(peak, (await render(name, 1 + i * 7919)).peak);
  return peak;
}

Object.assign(window, { ballSounds: { loudness, highestPeak } });
