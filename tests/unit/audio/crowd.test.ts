import { statSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, type FakeSource } from './fake-audio';

const data = new Float32Array(4800).fill(0.5, 480);

/** The crowd (#2878) on a recording stand-in for Web Audio. `rand` 0 always draws the big cheer where it is allowed. */
describe('crowd', () => {
  let missing: (file: string) => boolean;
  beforeEach(() => {
    missing = () => false; FakeAudioContext.made = [];
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    vi.stubGlobal('OfflineAudioContext', class { decodeAudioData = async (bytes: ArrayBuffer) => ({ file: new TextDecoder().decode(bytes), sampleRate: 48000, getChannelData: () => data }); });
  });
  afterEach(() => vi.unstubAllGlobals());

  async function load(rand: () => number = () => 0) {
    vi.resetModules();
    const context = await import('../../../src/audio/context');
    const { loadRecordings } = await import('../../../src/audio/recordings');
    const { createCrowd } = await import('../../../src/audio/crowd');
    const { gameSounds } = await import('../../../src/audio/game-sounds');
    context.unlockAudio();
    await loadRecordings(async url => {
      const file = url.slice(url.lastIndexOf('/') + 1); if (missing(file)) throw new Error('offline');
      return new TextEncoder().encode(file).buffer as ArrayBuffer;
    });
    const ac = FakeAudioContext.made.at(-1)!, crowd = createCrowd(rand);
    const file = (s: FakeSource): string => (s.buffer as { file: string }).file.replace('-1.mp3', '');
    /** The files `play` schedules. */
    const heard = (play: () => void): string[] => { const before = ac.sources.length; play(); return ac.sources.slice(before).map(file); };
    /** One point: the last hit and who won. */
    const point = (side: 0 | 1, smash: boolean, winner: 0 | 1): string => heard(() => { crowd.hit(side, smash); crowd.point(winner); })[0]!;
    return { context, gameSounds, ac, crowd, heard, point };
  }

  it('cheers for a point, goes ooh and claps faster at match point, cheers or sighs at the end', async () => {
    const { ac, crowd, heard } = await load();
    expect(heard(() => crowd.point(0))).toEqual(['cheer-small']);
    const before = ac.sources.length;
    expect(heard(() => crowd.matchPoint())).toEqual(['ooh', ...Array(6).fill('clap')]);
    const claps = ac.sources.slice(before + 1).map(s => s.startAt!), gaps = claps.slice(1).map((at, i) => at - claps[i]!);
    expect(gaps.every((gap, i) => i === 0 || gap < gaps[i - 1]!)).toBe(true);
    expect(heard(() => crowd.end(0, 'set'))).toEqual(['cheer-small']);
    expect(heard(() => crowd.end(0, 'won'))).toEqual(['cheer-small', 'cheer-small', ...Array(6).fill('clap')]);
    expect(heard(() => crowd.end(1, 'lost'))).toEqual(['aah']);
  });

  it('the big crowd cheers only for a smash of the side that wins the point', async () => {
    const { crowd, heard, point } = await load();
    expect(point(0, false, 0)).toBe('cheer-small');
    expect(point(1, true, 0)).toBe('cheer-small');   // smashed out: the other side wins
    expect(heard(() => { crowd.hit(0, true); crowd.hit(1, false); crowd.point(0); })).toEqual(['cheer-small']);   // the smash was returned
    expect(point(0, true, 0)).toBe('cheer-big');
    expect(heard(() => crowd.point(0))).toEqual(['cheer-small']);   // no hit since the last point
  });

  it('never cheers big on two points in a row, and for about half of the points a smash wins', async () => {
    let seed = 7;
    const { point } = await load(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
    // One point in five is won by a smash, as in bot matches.
    const points = Array.from({ length: 5000 }, (_, i) => { const smash = (i * 7919) % 5 === 0 || (i * 31) % 97 === 0; return { smash, big: point(0, smash, 0) === 'cheer-big' }; });
    expect(points.filter((p, i) => p.big && (points[i - 1]?.big || !p.smash))).toEqual([]);
    const share = points.filter(p => p.big).length / points.filter(p => p.smash).length;
    expect(share).toBeGreaterThan(0.45); expect(share).toBeLessThan(0.58);
    const { point: always } = await load(() => 0);
    expect(Array.from({ length: 4 }, () => always(0, true, 0))).toEqual(['cheer-big', 'cheer-small', 'cheer-big', 'cheer-small']);
  });

  it('is silent without its recordings, and small without the big one', async () => {
    missing = f => f.startsWith('cheer');
    const silent = await load();
    expect(silent.heard(() => silent.crowd.point(0))).toEqual([]);
    missing = f => f.startsWith('cheer-big');
    const small = await load();
    expect(small.point(0, true, 0)).toBe('cheer-small');
  });

  it('has its own output that mute closes, apart from the effects', async () => {
    const { context, ac, crowd } = await load();
    const effects = context.busOut(ac as unknown as AudioContext, 'fx'), people = context.busOut(ac as unknown as AudioContext, 'ambience') as GainNode;
    expect(people).not.toBe(effects);
    crowd.point(0);
    context.setMuted(true); expect(people.gain.value).toBe(0);
    context.setMuted(false); expect(people.gain.value).toBe(1);
  });

  it('the sample of the settings is one small cheer, and the next one takes over from it (#2880)', async () => {
    const { ac, crowd, heard } = await load();
    const { crowdSample } = await import('../../../src/audio/crowd');
    expect(heard(crowdSample)).toEqual(['cheer-small']);
    const first = ac.sources.at(-1)!, end = first.stopAt!;
    crowd.stop(); expect(first.stopAt).toBe(end);   // the match crowd is stopped on every tick in the menus
    ac.currentTime = 0.5; crowdSample(); expect(first.stopAt).toBeLessThan(end);
  });

  it('a stop fades the reaction out and ends every part of it, also those still to come', async () => {
    const { ac, crowd } = await load();
    const before = ac.gains.length;
    crowd.matchPoint(); ac.currentTime = 0.3; crowd.stop();
    const fade = ac.gains.slice(before).flatMap(g => g.gain.events).find(e => e.kind === 'lin')!;
    expect(fade.value).toBe(0); expect(fade.at).toBeCloseTo(0.34);
    expect(ac.sources.every(s => s.stopAt! >= fade.at && s.stopAt! < 0.4)).toBe(true);
    const stops = ac.sources.map(s => s.stopAt); ac.currentTime = 1; crowd.stop();
    expect(ac.sources.map(s => s.stopAt)).toEqual(stops);   // nothing plays any more
  });

  it('a new reaction takes over from the last one, so two never add up', async () => {
    const { ac, crowd } = await load();
    crowd.point(0); ac.currentTime = 0.83; crowd.point(0);
    expect(ac.sources[0]!.stopAt).toBeCloseTo(0.83 + 0.26);
  });

  it('applause dies down over a second under the ooh of a match point, and a stop ends both at once (#2916)', async () => {
    const { ac, crowd } = await load();
    crowd.point(0); const cheer = ac.sources.at(-1)!;
    ac.currentTime = 0.83; crowd.matchPoint(); const ooh = ac.sources.slice(ac.sources.indexOf(cheer) + 1);
    expect(cheer.stopAt).toBeCloseTo(0.83 + 1.01);
    ac.currentTime = 1; crowd.stop();
    expect([cheer, ...ooh].filter(s => s.stopAt! > 1.06)).toEqual([]);
  });

  it('never leaves two former reactions fading (#2916)', async () => {
    const { ac, crowd } = await load();
    crowd.point(0); const cheer = ac.sources.at(-1)!;
    ac.currentTime = 0.83; crowd.matchPoint(); ac.currentTime = 1; crowd.point(0);
    expect(cheer.stopAt).toBeCloseTo(1.26);
  });

  it('a stop or a new reaction during the slow fade does not wait for its end (#2916)', async () => {
    const { ac, crowd } = await load();
    crowd.point(0); const first = ac.sources.at(-1)!; ac.currentTime = 2.5; crowd.stop();
    expect(first.stopAt).toBeCloseTo(2.55);
    crowd.point(0); const second = ac.sources.at(-1)!; ac.currentTime = 5; crowd.point(0);
    expect(second.stopAt).toBeCloseTo(5.26);
  });

  /**
   * Before #2916, seconds from the start of a cheer: where its full level ended, and where it was silent. A won match played
   * the whole recording of that time, 3.0 s of the small cheer and 4.6 s of the big one, so its speed counts there.
   */
  const before = (moment: 'point' | 'set' | 'won', file: string, rate: number): { full: number; end: number } => {
    if (moment !== 'won') return moment === 'point' ? { full: 1.9, end: 2.15 } : { full: 2.6, end: 2.85 };
    const whole = (file.startsWith('cheer-big') ? 4.6 : 3) / rate;
    return { full: whole, end: whole };
  };
  it.each([['point', false], ['point', true], ['set', false], ['set', true], ['won', false], ['won', true]] as const)('the applause of %s (big: %s) lasts longer and fades out slowly before its recording ends (#2916)', async (moment, big) => {
    const { ac, crowd } = await load(() => 1);   // 1 draws the highest speed, which uses up a recording soonest
    crowd.react(moment, big);
    const levels = ac.gains.slice(-ac.sources.length);   // one per source; the buses and the output of the reaction come first
    const cheers = ac.sources.map((source, i) => ({ source, level: levels[i]! })).filter(({ source }) => /^cheer/.test((source.buffer as { file: string }).file));
    expect(cheers).toHaveLength(moment === 'won' ? 2 : 1);
    for (const { source, level } of cheers) {
      const fade = level.gain.events.at(-1)!, seconds = fade.at - source.startAt!;
      expect(fade.kind).toBe('curve');
      expect(fade.at - fade.from!).toBeGreaterThanOrEqual(1);
      expect(fade.value).toBeCloseTo(0);
      expect(fade.curve![0]).toBeCloseTo(level.gain.events[0]!.value);   // no step where the fade starts
      expect(source.stopAt!).toBeGreaterThanOrEqual(fade.at);
      const { file } = source.buffer as { file: string }, rate = source.playbackRate.events[0]!.value, old = before(moment, file, rate);
      expect(seconds).toBeGreaterThan(old.end + 1);
      // After a point it dies down sooner, under the next serve; after a set and a match it first stays as loud as before.
      if (moment !== 'point') expect(fade.from! - source.startAt!).toBeGreaterThanOrEqual(old.full - 1e-6);
      const bytes = statSync(new URL(`../../../src/audio/sounds/${file}`, import.meta.url)).size;
      expect(seconds * rate).toBeLessThan(bytes * 8 / 56000 - 0.08);   // 56 kbit/s; the encoder pads up to 0.08 s
    }
  });

  it('a reset forgets the last smash and the last big cheer', async () => {
    const { crowd, heard, point } = await load();
    crowd.hit(0, true); crowd.reset();
    expect(heard(() => crowd.point(0))).toEqual(['cheer-small']);
    expect(point(0, true, 0)).toBe('cheer-big'); crowd.reset();
    expect(point(0, true, 0)).toBe('cheer-big');
  });
});
