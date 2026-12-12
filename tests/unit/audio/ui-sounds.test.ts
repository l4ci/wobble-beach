import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, lengthOf, peakOf } from './fake-audio';
import type { UiSound } from '../../../src/audio/ui-sounds';

async function load() {
  vi.resetModules();
  const context = await import('../../../src/audio/context');
  const ui = await import('../../../src/audio/ui-sounds');
  const { gameSounds } = await import('../../../src/audio/game-sounds');
  return { context, ui, gameSounds };
}

/** Plays one recipe on its own context and returns that context. */
async function record(kind: UiSound): Promise<FakeAudioContext> {
  const { ui } = await load();
  const ac = new FakeAudioContext();
  ui.UI_RECIPES[kind](ac as unknown as AudioContext, 0, ac.destination as unknown as AudioNode);
  return ac;
}

const TAPS: UiSound[] = ['tap', 'tab'];
const CONFIRMATIONS: UiSound[] = ['open', 'close', 'equip', 'purchase', 'error'];

describe('UI sounds (#2299)', () => {
  beforeEach(() => {
    FakeAudioContext.made = [];
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('every event of the ticket has its own sound', async () => {
    const { ui } = await load();
    expect([...ui.UI_SOUNDS].sort()).toEqual(['close', 'equip', 'error', 'open', 'purchase', 'tab', 'tap']);
  });

  it.each(TAPS)('tap sound %s lasts under 150 ms', async kind => {
    expect(lengthOf(await record(kind))).toBeLessThan(0.15);
  });

  it.each(CONFIRMATIONS)('confirmation %s lasts under 250 ms', async kind => {
    expect(lengthOf(await record(kind))).toBeLessThan(0.25);
  });

  it('open and close are one sweep up and the same sweep down, fitting the 200 ms opening and 150 ms closing', async () => {
    const open = await record('open'), close = await record('close');
    const sweep = (ac: FakeAudioContext) => ac.sources[0]!.frequency.events.map(e => e.value);
    expect(sweep(open)).toEqual([440, 660]);
    expect(sweep(close)).toEqual([660, 440]);
    expect(lengthOf(open)).toBeLessThanOrEqual(0.2);
    expect(lengthOf(close)).toBeLessThanOrEqual(0.15);
  });

  it.each([...TAPS, ...CONFIRMATIONS])('%s peaks at least 6 dB under a ball hit at serve speed', async kind => {
    const { gameSounds } = await load();
    gameSounds.hitSound(0, false, 13.2);
    const hit = peakOf(FakeAudioContext.made[0]!);
    expect(hit).toBeGreaterThan(0.1);
    expect(peakOf(await record(kind))).toBeLessThanOrEqual(hit / 2);
  });

  it('one action plays one sound: requests of one task merge, the strongest wins', async () => {
    vi.useFakeTimers();
    const { context, ui } = await load();
    context.unlockAudio();
    const ac = FakeAudioContext.made[0]!;
    ui.uiSound('tap'); ui.uiSound('purchase'); ui.uiSound('tab');
    expect(ac.sources.filter(s => s.kind === 'osc')).toHaveLength(0);   // nothing before the task ends
    vi.runAllTimers();
    expect(ac.sources.filter(s => s.kind === 'osc').map(s => s.frequency.events[0]!.value)).toEqual([988, 1319]);   // the purchase only
  });

  it('a Back press plays one sound: the close of the later history step replaces the held tap', async () => {
    vi.useFakeTimers();
    const { context, ui } = await load();
    context.unlockAudio();
    const ac = FakeAudioContext.made[0]!;
    const played = () => ac.sources.filter(s => s.kind === 'osc').map(s => s.frequency.events[0]!.value);
    ui.uiSound('tap'); ui.holdUiSounds();        // click task: the Back button taps, then history.go is called
    vi.advanceTimersByTime(5);
    expect(played()).toEqual([]);                 // the tap waits for the step
    ui.uiSound('close'); ui.releaseUiSounds();   // popstate task: the panel closes
    vi.runAllTimers();
    expect(played()).toEqual([660]);              // the close only
  });

  it('a held sound still plays when no history step arrives', async () => {
    vi.useFakeTimers();
    const { context, ui } = await load();
    context.unlockAudio();
    const ac = FakeAudioContext.made[0]!;
    ui.uiSound('tap'); ui.holdUiSounds();
    vi.advanceTimersByTime(400);
    expect(ac.sources.filter(s => s.kind === 'osc')).toHaveLength(1);
  });

  it('stays silent before the first gesture, while muted and at UI volume zero', async () => {
    vi.useFakeTimers();
    const { context, ui } = await load();
    ui.uiSound('tap'); vi.runAllTimers();
    expect(FakeAudioContext.made).toHaveLength(0);
    context.unlockAudio();
    const ac = FakeAudioContext.made[0]!, played = () => ac.sources.filter(s => s.kind === 'osc').length;
    context.setMuted(true); ui.uiSound('tap'); vi.runAllTimers();
    expect(played()).toBe(0);
    context.setMuted(false); context.setUiVolume(0); ui.uiSound('tap'); vi.runAllTimers();
    expect(played()).toBe(0);
    context.setUiVolume(5); ui.uiSound('tap'); vi.runAllTimers();
    expect(played()).toBe(1);
  });

  it('UI sounds go to their own bus, whose gain follows the UI volume and not the effects volume', async () => {
    const { context } = await load();
    const ac = new FakeAudioContext() as unknown as AudioContext;
    const ui = context.busOut(ac, 'ui') as unknown as { gain: { value: number } };
    const fx = context.audioOut(ac) as unknown as { gain: { value: number } };
    expect(ui).not.toBe(fx);
    context.setUiVolume(5);
    expect(ui.gain.value).toBeCloseTo(context.volumeGain(5));
    expect(fx.gain.value).toBe(1);
    context.setVolume(2);
    expect(ui.gain.value).toBeCloseTo(context.volumeGain(5));
  });
});
