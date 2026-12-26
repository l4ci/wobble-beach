import { readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, type FakeSource } from './fake-audio';

/** One decoded take: 10 ms of encoder padding, then the sound. `file` tells the takes apart. */
const decoded = (file: string) => {
  const data = new Float32Array(4800); data.fill(0.5, 480);
  return { file, sampleRate: 48000, getChannelData: () => data };
};

/** The game sounds with their recordings (#2877), on a recording stand-in for Web Audio. */
describe('recorded sounds', () => {
  let broken: (file: string) => boolean;
  let fetched: string[];

  async function load({ gesture = true, recordings = true } = {}) {
    vi.resetModules();
    const context = await import('../../../src/audio/context');
    const { loadRecordings } = await import('../../../src/audio/recordings');
    const { gameSounds } = await import('../../../src/audio/game-sounds');
    const loadAll = () => loadRecordings(async url => {
      const file = url.slice(url.lastIndexOf('/') + 1); fetched.push(file);
      if (broken(file)) throw new Error('offline');
      return new TextEncoder().encode(file).buffer as ArrayBuffer;
    });
    if (gesture) context.unlockAudio();
    if (recordings) await loadAll();
    const sources = (): FakeSource[] => FakeAudioContext.made.flatMap(c => c.sources);
    const takes = (): string[] => sources().map(s => (s.buffer as { file?: string } | null)?.file).filter(f => f !== undefined);
    return { context, gameSounds, loadAll, sources, takes };
  }
  beforeEach(() => {
    broken = () => false; fetched = []; FakeAudioContext.made = [];
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    vi.stubGlobal('OfflineAudioContext', class { decodeAudioData = async (bytes: ArrayBuffer) => {
      const file = new TextDecoder().decode(bytes); if (file === 'undecodable') throw new Error('decode'); return decoded(file);
    }; });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('plays the recording of each moment, from behind the encoder padding', async () => {
    const { gameSounds, sources, takes } = await load();
    gameSounds.hitSound(0, false, 13.2); gameSounds.hitSound(1, true, 20); gameSounds.netSound(); gameSounds.wallSound();
    gameSounds.jumpSound(0); gameSounds.landSound(1); gameSounds.sandSound();
    expect(takes().map(f => f.split('-')[0])).toEqual(['hit', 'smash', 'net', 'wall', 'jump', 'land', 'sand']);
    expect(sources().find(s => s.kind === 'buffer')!.offset).toBeCloseTo(0.0095, 4);
  });

  it('never plays the same take twice in a row, and uses every take', async () => {
    const { gameSounds, takes } = await load();
    const plays: Record<string, () => void> = {
      hit: () => gameSounds.hitSound(0, false, 13), smash: () => gameSounds.hitSound(1, true, 20), net: gameSounds.netSound, wall: gameSounds.wallSound,
      sand: gameSounds.sandSound, jump: () => gameSounds.jumpSound(0), land: () => gameSounds.landSound(1),
    };
    const { RECORDINGS } = await import('../../../src/audio/recordings');
    for (const [name, play] of Object.entries(plays)) {
      const before = takes().length;
      for (let i = 0; i < 200; i++) play();
      const heard = takes().slice(before);
      expect(heard.filter((f, i) => f === heard[i - 1]), name).toEqual([]);
      expect(new Set(heard).size, name).toBe(RECORDINGS[name as keyof typeof RECORDINGS]);
    }
  });

  it('countdown, serve, point and ends play the recordings of the preview, and the last countdown step is higher (#2878)', async () => {
    const { gameSounds, sources, takes } = await load();
    const heard = (play: () => void): string[] => { const before = takes().length; play(); return takes().slice(before).map(f => f.replace('-1.mp3', '')); };
    expect(heard(() => { gameSounds.countdownSound(2); gameSounds.countdownSound(1); })).toEqual(['tick', 'tick']);
    expect(sources().map(s => s.playbackRate.value)).toEqual([1, 1.12]);
    expect(heard(() => gameSounds.serveSound())).toEqual(['xylo-c6', 'marimba-c5']);
    expect(heard(() => gameSounds.pointSound('whistle'))).toEqual(['whistle-short']);
    expect(heard(() => gameSounds.matchEndSound('whistle', 'set'))).toEqual(['whistle-short', 'whistle-long', 'marimba-c5', 'marimba-c5', 'marimba-c5']);
    expect(heard(() => gameSounds.matchEndSound('whistle', 'won')).at(-1)).toBe('belltree');
    expect(heard(() => gameSounds.matchEndSound('whistle', 'lost'))).toEqual(['whistle-short', 'whistle-short', 'whistle-long', ...Array(4).fill('marimba-c4')]);
  });

  it('bell and bu-bup play no recording, at a point and at every end (#2878)', async () => {
    const { gameSounds, sources, takes } = await load();
    for (const style of ['bell', 'bubup'] as const) {
      gameSounds.pointSound(style);
      for (const end of ['set', 'won', 'lost'] as const) gameSounds.matchEndSound(style, end);
    }
    expect(takes()).toEqual([]); expect(sources().length).toBeGreaterThan(0);
  });

  it('a missing recording leaves its moments on the old sound (#2878)', async () => {
    broken = f => /^(tick|xylo|whistle-short|belltree)/.test(f);
    const { gameSounds, sources, takes } = await load();
    for (const play of [() => gameSounds.countdownSound(1), () => gameSounds.serveSound(), () => gameSounds.pointSound(), () => gameSounds.matchEndSound('whistle', 'won')]) {
      const before = sources().length; play(); expect(sources().length).toBeGreaterThan(before);
    }
    expect(takes()).toEqual([]);
  });

  it('plays the sound of before while a recording is missing, and stays silent where the game was silent', async () => {
    const { gameSounds, sources, takes } = await load({ recordings: false });
    gameSounds.jumpSound(0); gameSounds.landSound(0); gameSounds.sandSound();
    expect(sources()).toEqual([]);
    gameSounds.hitSound(0, false, 13); gameSounds.netSound(); gameSounds.wallSound();
    expect(sources().length).toBeGreaterThan(3);
    expect(takes()).toEqual([]);
  });

  it('one failed file leaves only its own sound on the old one, throws nothing and loads on the next call', async () => {
    broken = f => f.startsWith('net-2');
    const { gameSounds, loadAll, takes } = await load();
    gameSounds.netSound(); expect(takes()).toEqual([]);
    gameSounds.wallSound(); expect(takes()).toHaveLength(1);
    broken = () => false; fetched = [];
    await loadAll();
    expect(fetched.map(f => f.split('-')[0])).toEqual(['net', 'net', 'net']);
    gameSounds.netSound(); expect(takes()).toHaveLength(2);
  });

  it('a browser that cannot decode keeps the old sounds', async () => {
    vi.stubGlobal('OfflineAudioContext', undefined);
    const { gameSounds, sources, takes } = await load();
    gameSounds.hitSound(0, true, 20);
    expect(takes()).toEqual([]); expect(sources().length).toBeGreaterThan(0);
  });

  it('is silent before the first gesture, in a hidden tab and while muted', async () => {
    const { context, gameSounds, sources } = await load({ gesture: false });
    gameSounds.hitSound(0, false, 13); gameSounds.jumpSound(0);
    expect(sources()).toEqual([]);
    context.unlockAudio(); vi.stubGlobal('document', { hidden: true });
    gameSounds.hitSound(0, false, 13); gameSounds.landSound(0);
    expect(sources()).toEqual([]);
    vi.stubGlobal('document', { hidden: false }); context.setMuted(true);
    gameSounds.hitSound(0, false, 13); gameSounds.sandSound();
    expect(sources()).toEqual([]);
    context.setMuted(false); gameSounds.sandSound();
    expect(sources()).toHaveLength(1);
  });

  it('volume and mute reach a tail that still plays', async () => {
    const { context, gameSounds } = await load();
    gameSounds.sandSound();
    const bus = FakeAudioContext.made[0]!.gains.find(g => g.gain.events.length === 0)!;
    context.setVolume(5); expect(bus.gain.value).toBeCloseTo(0.25);
    context.setMuted(true); expect(bus.gain.value).toBe(0);
    context.setMuted(false); expect(bus.gain.value).toBeCloseTo(0.25);
  });

  it('lists exactly the files in the folder', async () => {
    const { RECORDINGS } = await import('../../../src/audio/recordings');
    const listed = Object.entries(RECORDINGS).flatMap(([name, takes]) => Array.from({ length: takes }, (_, i) => `${name}-${i + 1}.mp3`));
    expect(readdirSync('src/audio/sounds').filter(f => f.endsWith('.mp3')).sort()).toEqual(listed.sort());
  });
});
