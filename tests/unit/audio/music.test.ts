import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext } from './fake-audio';
import { loopPosition, prepareLoop } from '../../../src/audio/music';

const SR = 1000;

describe('seamless loop (#2315)', () => {
  /** 0.1 s of encoder padding, 2 s of music, 0.05 s of padding. */
  const padded = (): Float32Array => {
    const c = new Float32Array(2150);
    for (let i = 100; i < 2100; i++) c[i] = 0.5 * Math.sin(i / 40) + 0.2;
    return c;
  };

  it('cuts the padding at both ends and loops back to where the crossfade ends', () => {
    const left = padded(), right = padded();
    const p = prepareLoop([left, right], SR, 0.25);
    expect(p.start).toBeCloseTo(0.1);
    expect(p.loopEnd).toBeCloseTo(2.1);
    expect(p.loopStart).toBeCloseTo(0.35);
  });

  it('the samples before the loop point lead into the sample after it: no jump, so no click', () => {
    const c = padded(), head = c.slice();
    const p = prepareLoop([c], SR, 0.25);
    const last = c[Math.round(p.loopEnd * SR) - 1]!, next = c[Math.round(p.loopStart * SR)]!;
    expect(Math.abs(last - next)).toBeLessThan(0.05);
    // the crossfade ends on the head of the music, not on the tail
    expect(last).toBeCloseTo(head[Math.round(p.loopStart * SR) - 1]!, 1);
  });

  it('the crossfade keeps equal power: no dip in loudness at the loop point', () => {
    const c = new Float32Array(4000).fill(0.5);
    prepareLoop([c], SR, 1);
    for (let i = 3000; i < 4000; i++) expect(c[i]!).toBeGreaterThanOrEqual(0.5 - 1e-6);
  });

  it('silence stays silence and gives a plain loop', () => {
    expect(prepareLoop([new Float32Array(100)], SR)).toEqual({ start: 0, loopStart: 0, loopEnd: 0.1 });
  });

  it('positions past the loop end wrap into the loop', () => {
    const p = { start: 0.1, loopStart: 0.35, loopEnd: 2.1 };
    expect(loopPosition(p, 0.1, 1)).toBeCloseTo(1.1);
    expect(loopPosition(p, 0.1, 2.5)).toBeCloseTo(0.35 + (2.6 - 0.35) % 1.75);
  });
});

describe('menu music player (#2315)', () => {
  let fetches: string[];
  let fail: boolean;

  async function load() {
    vi.resetModules();
    const context = await import('../../../src/audio/context');
    const music = await import('../../../src/audio/music');
    const player = music.createMusicPlayer({
      fetchBytes: url => { fetches.push(url); return fail ? Promise.reject(new Error('offline')) : Promise.resolve(new ArrayBuffer(8)); },
    });
    return { context, music, player };
  }
  const settle = () => new Promise(r => setTimeout(r, 0));
  const sources = () => FakeAudioContext.made[0]!.sources.filter(s => s.kind === 'buffer' && s.buffer);

  beforeEach(() => {
    fetches = []; fail = false;
    FakeAudioContext.made = [];
    FakeAudioContext.decode = () => {
      const c = new Float32Array(48000 * 4); for (let i = 4800; i < c.length - 4800; i++) c[i] = 0.3;
      return Promise.resolve({ numberOfChannels: 1, sampleRate: 48000, length: c.length, getChannelData: () => c });
    };
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('waits for the first gesture: no fetch, no context before it', async () => {
    const { music, player } = await load();
    player.want(music.MENU_TRACK);
    await settle();
    expect(fetches).toEqual([]);
    expect(FakeAudioContext.made).toHaveLength(0);
  });

  it('after the gesture it fetches the track once, then loops it with a fade-in of 1 to 2 s', async () => {
    const { context, music, player } = await load();
    context.unlockAudio();
    for (let i = 0; i < 5; i++) player.want(music.MENU_TRACK);   // every tick asks again
    await settle();
    expect(fetches).toEqual([music.MENU_TRACK.url]);
    const [src] = sources();
    expect(src?.loop).toBe(true);
    expect(src?.offset).toBeCloseTo(0.1);
    expect(src?.loopEnd).toBeCloseTo(3.9);
    const fade = FakeAudioContext.made[0]!.gains.find(g => g.gain.events.some(e => e.kind === 'lin'))!;
    const ramp = fade.gain.events.find(e => e.kind === 'lin')!;
    expect(ramp.value).toBe(1);
    expect(ramp.at).toBeGreaterThanOrEqual(1);
    expect(ramp.at).toBeLessThanOrEqual(2);
    expect(player.playingTrack()).toBe('beach');
  });

  it('a match fades it out; back in the menus it fades in where it stopped', async () => {
    const { context, music, player } = await load();
    context.unlockAudio();
    player.want(music.MENU_TRACK); await settle();
    const ac = FakeAudioContext.made[0]!;
    ac.currentTime = 2;
    player.want(null);
    const first = sources()[0]!;
    expect(first.stopAt).toBeCloseTo(2 + music.MUSIC_FADE_OUT_S);
    expect(player.playingTrack()).toBeNull();
    player.want(music.MENU_TRACK); await settle();
    const second = sources()[1]!;
    expect(second.offset).toBeCloseTo(0.1 + 2 + music.MUSIC_FADE_OUT_S);
  });

  it('a match holds no decoded track; the menus decode it again from the kept file, without a second fetch', async () => {
    let decodes = 0;
    const decode = FakeAudioContext.decode;
    FakeAudioContext.decode = bytes => { decodes++; return decode(bytes); };
    const { context, music, player } = await load();
    context.unlockAudio();
    player.want(music.MENU_TRACK); await settle();
    expect(player.loopOf('beach')).not.toBeNull();
    player.want(null); await settle();
    expect(player.loopOf('beach')).toBeNull();   // about 74 MB of samples freed while the match runs
    player.want(music.MENU_TRACK); await settle();
    expect(decodes).toBe(2);
    expect(fetches).toEqual([music.MENU_TRACK.url]);
    expect(player.playingTrack()).toBe('beach');
  });

  it('pauses while the tab is hidden and goes on when it shows again', async () => {
    const { context, music, player } = await load();
    context.unlockAudio();
    player.want(music.MENU_TRACK); await settle();
    player.setHidden(true);
    expect(player.playingTrack()).toBeNull();
    expect(sources()[0]!.stopAt).not.toBeNull();
    player.setHidden(false);
    expect(player.playingTrack()).toBe('beach');
  });

  it('mute and a music volume of zero stop it; the volume moves only the music bus', async () => {
    const { context, music, player } = await load();
    context.unlockAudio();
    player.want(music.MENU_TRACK); await settle();
    context.setMuted(true);
    expect(player.playingTrack()).toBeNull();
    context.setMuted(false);
    expect(player.playingTrack()).toBe('beach');
    context.setMusicVolume(0);
    expect(player.playingTrack()).toBeNull();
    context.setMusicVolume(4);
    expect(player.playingTrack()).toBe('beach');
    const ac = FakeAudioContext.made[0]! as unknown as AudioContext;
    const bus = context.busOut(ac, 'music') as unknown as { gain: { value: number } };
    expect(bus.gain.value).toBeGreaterThan(0);
    expect(bus.gain.value).toBeLessThan(context.volumeGain(4));   // music sits under the effects at the same step
    expect((context.audioOut(ac) as unknown as { gain: { value: number } }).gain.value).toBe(1);
  });

  it('a failed load stays silent and is not fetched again until the wish changes', async () => {
    fail = true;
    const { context, music, player } = await load();
    context.unlockAudio();
    player.want(music.MENU_TRACK); await settle();
    for (let i = 0; i < 5; i++) player.want(music.MENU_TRACK);
    await settle();
    expect(fetches).toHaveLength(1);
    fail = false;
    player.want(null); player.want(music.MENU_TRACK); await settle();
    expect(fetches).toHaveLength(2);
    expect(player.playingTrack()).toBe('beach');
  });
});
