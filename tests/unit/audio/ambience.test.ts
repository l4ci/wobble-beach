import { readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENAS } from '../../../src/config/arenas';
import { FakeAudioContext, type FakeSource } from './fake-audio';

/** The arena backgrounds (#2880) on a recording stand-in for Web Audio. */
describe('arena backgrounds', () => {
  let fetches: string[];
  async function load() {
    vi.resetModules();
    const context = await import('../../../src/audio/context');
    const { BEDS, createAmbience } = await import('../../../src/audio/ambience');
    const player = createAmbience({ fetchBytes: url => { fetches.push(url.slice(url.lastIndexOf('/') + 1)); return Promise.resolve(new ArrayBuffer(8)); } });
    return { context, BEDS, player };
  }
  const settle = () => new Promise(r => setTimeout(r, 0));
  const sources = (): FakeSource[] => FakeAudioContext.made.flatMap(c => c.sources);
  /** The gain the last started background fades to. */
  const level = (): number => FakeAudioContext.made[0]!.gains.flatMap(g => g.gain.events).filter(e => e.kind === 'lin' && e.value > 0).at(-1)!.value;

  beforeEach(() => {
    fetches = []; FakeAudioContext.made = [];
    FakeAudioContext.decode = () => {
      const c = new Float32Array(48000 * 6).fill(0.3, 4800, 48000 * 6 - 4800);
      return Promise.resolve({ numberOfChannels: 1, sampleRate: 48000, length: c.length, getChannelData: () => c });
    };
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('has one shipped file for each arena, and no other file', async () => {
    const { BEDS } = await load();
    expect(Object.keys(BEDS).sort()).toEqual([...ARENAS].sort());
    expect(ARENAS.map(id => BEDS[id].url.slice(BEDS[id].url.lastIndexOf('/') + 1)).sort()).toEqual(readdirSync('src/audio/sounds/beds').sort());
  });

  it('loads only the wanted arena and loops one source at the level of the preview', async () => {
    const { context, BEDS, player } = await load();
    context.unlockAudio();
    // Decibels of the approved preview (#2875, `levels.json`).
    const approved = { beach: -27, city: -26.7, stadium: -22.4, jungle: -26.2, snow: -30.2, canyon: -28, lake: -29.1, moon: -31.2, cove: -27.4 };
    for (const id of ARENAS) {
      player.want(BEDS[id]); await settle();
      expect(20 * Math.log10(level()), id).toBeCloseTo(approved[id], 5);
      const source = sources().at(-1)!;
      expect(source.loop).toBe(true);
      expect(source.loopEnd - source.loopStart).toBeCloseTo(6 - 0.2 - 1);   // padding cut, one second of crossfade
    }
    expect(fetches).toEqual(ARENAS.map(id => `bed-${id}.mp3`));
    expect(sources().filter(s => s.stopAt === null)).toHaveLength(1);
  });

  it('follows its own volume, not the music volume, and shares it with the crowd', async () => {
    const { context, BEDS, player } = await load();
    context.unlockAudio(); context.setMusicVolume(0);
    player.want(BEDS.snow); await settle();
    expect(player.playingTrack()).toBe('snow');
    const bus = context.busOut(FakeAudioContext.made[0]! as unknown as AudioContext, 'ambience') as GainNode;
    context.setAmbienceVolume(5); expect(bus.gain.value).toBeCloseTo(0.25);
    context.setVolume(0); expect(bus.gain.value).toBeCloseTo(0.25);
    context.setAmbienceVolume(0); expect(player.playingTrack()).toBeNull();
    context.setAmbienceVolume(10); expect(player.playingTrack()).toBe('snow');
  });

  it('mute, a hidden tab and the end of the wish stop it; at volume zero nothing is fetched', async () => {
    const { context, BEDS, player } = await load();
    context.unlockAudio(); context.setAmbienceVolume(0);
    player.want(BEDS.moon); await settle();
    expect(fetches).toEqual([]);
    context.setAmbienceVolume(10); await settle();
    expect(player.playingTrack()).toBe('moon');
    context.setMuted(true); expect(player.playingTrack()).toBeNull();
    context.setMuted(false); expect(player.playingTrack()).toBe('moon');
    player.setHidden(true); expect(player.playingTrack()).toBeNull();
    player.setHidden(false); expect(player.playingTrack()).toBe('moon');
    player.want(null); expect(player.playingTrack()).toBeNull();
    expect(sources().every(s => s.stopAt !== null)).toBe(true);
  });
});
