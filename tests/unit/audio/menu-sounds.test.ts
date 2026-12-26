import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, type FakeSource } from './fake-audio';
import type { UiSound } from '../../../src/audio/ui-sounds';

/** One decoded take without encoder padding; `file` tells the takes apart. */
const decoded = (file: string) => ({ file, sampleRate: 48000, getChannelData: () => new Float32Array(4800).fill(0.5) });

/** The takes of each sound in the approved preview (#2875), in the order they start. */
const PREVIEW: Record<UiSound | 'gold' | 'levelUp', string[]> = {
  tap: ['tap-1'], tab: ['tab-1'], open: ['cloth-1', 'tab-1'], close: ['cloth-2', 'tab-1'], equip: ['cloth-2', 'tab-1'],
  purchase: ['coins-2', 'glock-c6-1', 'glock-c6-1'], error: ['marimba-c4-1', 'marimba-c4-1'],
  gold: ['coins-1', 'glock-c6-1'], levelUp: ['marimba-c5-1', 'marimba-c5-1', 'marimba-c5-1', 'marimba-c5-1', 'glock-c6-1', 'belltree-1'],
};
/** The approved start (seconds), first and settled playback rate and bend time of each take, with the random pitch step at zero. */
const APPROVED: Record<UiSound | 'gold' | 'levelUp', [start: number, from: number, rate: number, bendTime?: number][]> = {
  tap: [[0, 1, 1]], tab: [[0, 1, 1]],
  open: [[0, 0.9375, 1.25, 0.16], [0, 0.75, 0.75]], close: [[0, 1.17, 0.9, 0.13], [0, 0.6, 0.6]], equip: [[0, 1.1, 1.1], [0.07, 0.715, 1.1, 0.05]],
  purchase: [[0, 1, 1], [0.05, 1.26, 1.26], [0.14, 1.682, 1.682]], error: [[0, 0.9964, 0.94, 0.09], [0.13, 0.8374, 0.79, 0.12]],
  gold: [[0, 1, 1], [0.03, 1.498, 1.498]],
  levelUp: [[0, 0.95, 1, 0.06], [0.09, 1.197, 1.26, 0.06], [0.18, 1.4231, 1.498, 0.06], [0.27, 1.9, 2, 0.06], [0.27, 1, 1], [0.29, 1, 1]],
};
const UI = ['tap', 'tab', 'open', 'close', 'equip', 'purchase', 'error'] as const;

describe('recorded menu and reward sounds (#2879)', () => {
  let broken: RegExp, fetched: string[];
  async function load(recordings = true) {
    vi.resetModules();
    const context = await import('../../../src/audio/context');
    const { loadRecordings } = await import('../../../src/audio/recordings');
    const ui = await import('../../../src/audio/ui-sounds');
    const reward = await import('../../../src/audio/reward-sounds');
    const loadAll = () => loadRecordings(async url => {
      const file = url.slice(url.lastIndexOf('/') + 1, -4);
      fetched.push(file);
      if (broken.test(file)) throw new Error('offline');
      return new TextEncoder().encode(file).buffer as ArrayBuffer;
    });
    context.unlockAudio();
    if (recordings) await loadAll();
    const ac = FakeAudioContext.made[0]!;
    const takes = (from = 0): string[] => ac.sources.slice(from).flatMap(s => (s.buffer as { file?: string } | null)?.file ?? []);
    const synthetic = (from = 0): FakeSource[] => ac.sources.slice(from).filter(s => s.kind === 'osc');
    /** Gains of the output buses: they carry a value and no events. */
    const buses = (): number[] => ac.gains.filter(g => g.gain.events.length === 0).map(g => g.gain.value);
    return { context, ui, reward, loadAll, ac, takes, synthetic, buses };
  }
  beforeEach(() => {
    broken = /^$/; fetched = []; FakeAudioContext.made = [];
    vi.useFakeTimers();
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    vi.stubGlobal('OfflineAudioContext', class { decodeAudioData = async (bytes: ArrayBuffer) => decoded(new TextDecoder().decode(bytes)); });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it.each(UI)('%s plays the recordings of the preview and no tone', async kind => {
    const { ui, takes, synthetic } = await load();
    ui.uiSound(kind); vi.runAllTimers();
    expect(takes()).toEqual(PREVIEW[kind]); expect(synthetic()).toEqual([]);
  });

  it.each(['gold', 'levelUp'] as const)('%s plays the recordings of the preview and no tone', async kind => {
    const { reward, takes, synthetic } = await load();
    reward.rewardSound(kind); vi.runAllTimers();
    expect(takes()).toEqual(PREVIEW[kind]); expect(synthetic()).toEqual([]);
  });

  it.each([...UI, 'gold', 'levelUp'] as const)('%s starts, bends and pitches each take as approved (#2875)', async kind => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { ui, reward, ac } = await load();
    if (kind === 'gold' || kind === 'levelUp') reward.playRewardSound(kind); else ui.playUiSound(kind);
    expect(ac.sources).toHaveLength(APPROVED[kind].length);
    APPROVED[kind].forEach(([start, from, rate, bendTime], i) => {
      const { startAt, playbackRate: { events } } = ac.sources[i]!, take = PREVIEW[kind][i];
      expect(startAt, take).toBeCloseTo(start, 4);
      const wanted = [{ kind: 'set', value: from, at: start }, ...bendTime ? [{ kind: 'exp', value: rate, at: start + bendTime }] : []];
      expect(events, take).toEqual(wanted.map(e => ({ kind: e.kind, value: expect.closeTo(e.value, 4), at: expect.closeTo(e.at, 4) })));
    });
  });

  it('the random pitch step stays within 4, 3 and 5 % for button, tab and gold', async () => {
    const { ui, reward, ac } = await load();
    vi.spyOn(Math, 'random').mockReturnValue(1);
    ui.playUiSound('tap'); ui.playUiSound('tab'); reward.playRewardSound('gold');
    expect(ac.sources.slice(0, 3).map(s => s.playbackRate.value)).toEqual([1.04, 1.03, 1.05].map(v => expect.closeTo(v, 4)));
  });

  it('the files of the menu, gold and level-up sounds load before all others', async () => {
    await load();
    const needed = new Set(Object.values(PREVIEW).flat());
    expect(new Set(fetched.slice(0, needed.size))).toEqual(needed);
  });

  it.each(['quest', 'item', 'tournament'] as const)('%s has no recording and keeps its sound', async kind => {
    const { reward, takes, synthetic } = await load();
    reward.rewardSound(kind); vi.runAllTimers();
    expect(takes()).toEqual([]); expect(synthetic().length).toBeGreaterThan(2);
  });

  it('a press before the recordings are loaded plays the synthetic sound, a later press the recording', async () => {
    const { ui, reward, loadAll, ac, takes, synthetic } = await load(false);
    for (const kind of UI) { const from = ac.sources.length; ui.uiSound(kind); vi.runAllTimers(); expect(synthetic(from).length, kind).toBeGreaterThan(0); }
    for (const kind of ['gold', 'levelUp'] as const) { const from = ac.sources.length; reward.playRewardSound(kind); expect(synthetic(from).length, kind).toBeGreaterThan(0); }
    expect(takes()).toEqual([]);
    await loadAll();
    vi.advanceTimersByTime(400);
    ui.uiSound('tap'); vi.runAllTimers();
    expect(takes()).toEqual(['tap-1']);
  });

  it('one missing file leaves every sound that needs it on the synthetic one, without a single recorded part', async () => {
    broken = /^glock/;
    const { ui, reward, ac, takes, synthetic } = await load();
    for (const play of [() => ui.playUiSound('purchase'), () => reward.playRewardSound('gold'), () => reward.playRewardSound('levelUp')]) {
      const from = ac.sources.length; play(); expect(synthetic(from).length).toBeGreaterThan(0);
    }
    expect(takes()).toEqual([]);
    ui.playUiSound('error'); expect(takes()).toEqual(PREVIEW.error);
  });

  it('menu and reward recordings follow the menu volume and mute, not the effects volume', async () => {
    const { context, ui, reward, takes, buses } = await load();
    context.setVolume(2); context.setUiVolume(5);
    ui.uiSound('tap'); vi.runAllTimers(); reward.rewardSound('gold'); vi.runAllTimers();
    expect(takes()).toEqual([...PREVIEW.tap, ...PREVIEW.gold]);
    expect(buses()).toEqual([context.volumeGain(5)]);
    context.setMuted(true); ui.uiSound('error'); reward.rewardSound('levelUp'); vi.runAllTimers();
    context.setMuted(false); context.setUiVolume(0); ui.uiSound('error'); reward.rewardSound('levelUp'); vi.runAllTimers();
    expect(takes()).toHaveLength(3);
  });

  it('a reward that lands during a recorded one starts when that one has faded, at one start time for all its parts', async () => {
    const { reward, ac, takes } = await load();
    reward.rewardSound('levelUp'); vi.advanceTimersByTime(0);
    const from = ac.sources.length;
    reward.rewardSound('gold'); vi.runAllTimers();
    expect(takes(from)).toEqual(PREVIEW.gold);
    const starts = ac.sources.slice(from).map(s => s.startAt!);
    expect(starts[0]).toBeCloseTo(reward.rewardLength('levelUp')); expect(starts[1]! - starts[0]!).toBeCloseTo(0.03);
  });

  it('the time a reward takes in the queue rises with its size, before and after the recordings are loaded', async () => {
    const { reward, loadAll } = await load(false);
    const rising = () => { const l = reward.REWARD_SOUNDS.map(reward.rewardLength); expect(l).toEqual([...new Set(l)].sort((a, b) => a - b)); return l; };
    const before = rising(); await loadAll(); expect(rising()).not.toEqual(before);
  });
});
