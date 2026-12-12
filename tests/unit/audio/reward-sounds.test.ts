import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, lengthOf, peakOf } from './fake-audio';
import type { RewardSound } from '../../../src/audio/reward-sounds';

async function load() {
  vi.resetModules();
  const context = await import('../../../src/audio/context');
  const reward = await import('../../../src/audio/reward-sounds');
  const ui = await import('../../../src/audio/ui-sounds');
  const { gameSounds } = await import('../../../src/audio/game-sounds');
  return { context, reward, ui, gameSounds };
}

/** Plays one recipe on its own context and returns that context. */
async function record(kind: RewardSound): Promise<FakeAudioContext> {
  const { reward } = await load();
  const ac = new FakeAudioContext();
  reward.REWARD_RECIPES[kind](ac as unknown as AudioContext, 0, ac.destination as unknown as AudioNode);
  return ac;
}

/** The order of the ticket (#2300 AC-2): length and weight rise from gold to tournament win. */
const ORDER: RewardSound[] = ['gold', 'quest', 'levelUp', 'item', 'tournament'];
const notes = (ac: FakeAudioContext) => ac.sources.filter(s => s.kind === 'osc').map(s => `${s.type}:${s.frequency.events.map(e => Math.round(e.value)).join('>')}@${s.startAt}`);

describe('reward sounds (#2300)', () => {
  beforeEach(() => {
    FakeAudioContext.made = [];
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('every reward of the ticket has its own sound, distinct from the others and from every UI sound', async () => {
    const { reward, ui } = await load();
    expect([...reward.REWARD_SOUNDS]).toEqual(ORDER);
    const prints = await Promise.all(ORDER.map(async k => notes(await record(k)).join(' ')));
    for (const kind of ui.UI_SOUNDS) {
      const ac = new FakeAudioContext();
      ui.UI_RECIPES[kind](ac as unknown as AudioContext, 0, ac.destination as unknown as AudioNode);
      prints.push(notes(ac).join(' '));
    }
    expect(new Set(prints).size).toBe(prints.length);
  });

  it('length and weight rise in the order of the ticket; gold stays short enough to repeat', async () => {
    const recorded = await Promise.all(ORDER.map(record));
    const lengths = recorded.map(ac => lengthOf(ac)), voices = recorded.map(ac => ac.sources.length);
    for (let i = 1; i < ORDER.length; i++) {
      expect(lengths[i], `${ORDER[i]} longer than ${ORDER[i - 1]}`).toBeGreaterThan(lengths[i - 1]!);
      expect(voices[i], `${ORDER[i]} has at least as many voices as ${ORDER[i - 1]}`).toBeGreaterThanOrEqual(voices[i - 1]!);
    }
    expect(lengths[0]).toBeLessThanOrEqual(0.2);
    const { reward } = await load();
    ORDER.forEach((k, i) => expect(reward.REWARD_LENGTH[k]).toBeCloseTo(lengths[i]!, 2));
  });

  it.each(ORDER)('%s peaks under a ball hit at serve speed', async kind => {
    const { gameSounds } = await load();
    gameSounds.hitSound(0, false, 13.2);
    const hit = peakOf(FakeAudioContext.made[0]!);
    expect(peakOf(await record(kind))).toBeLessThan(hit / 2);
  });

  it('uses the UI bus, so the UI volume and mute apply; silent before the first gesture', async () => {
    vi.useFakeTimers();
    const { context, reward } = await load();
    reward.rewardSound('gold'); vi.runAllTimers();
    expect(FakeAudioContext.made).toHaveLength(0);
    context.unlockAudio();
    const ac = FakeAudioContext.made[0]!, played = () => ac.sources.filter(s => s.kind === 'osc').length;
    context.setMuted(true); reward.rewardSound('gold'); vi.runAllTimers();
    expect(played()).toBe(0);
    context.setMuted(false); context.setUiVolume(0); reward.rewardSound('gold'); vi.runAllTimers();
    expect(played()).toBe(0);
    context.setUiVolume(5); reward.rewardSound('gold'); vi.runAllTimers();
    expect(played()).toBeGreaterThan(0);
    // Bus gains carry no events, only `.value`: the one bus made is the UI bus at the UI volume, not the effects bus.
    const buses = ac.gains.filter(g => g.gain.events.length === 0);
    expect(buses.map(g => g.gain.value)).toEqual([context.volumeGain(5)]);
  });

  it('rewards of one task play as one: the biggest', async () => {
    vi.useFakeTimers();
    const { context, reward } = await load();
    context.unlockAudio();
    const ac = FakeAudioContext.made[0]!;
    reward.rewardSound('gold'); reward.rewardSound('levelUp'); reward.rewardSound('quest');
    expect(notes(ac)).toEqual([]);
    vi.advanceTimersByTime(0);
    const alone = await record('levelUp');
    expect(notes(ac)).toEqual(notes(alone));
  });

  it('a reward that lands while another still plays waits for its end; a burst merges into one waiting sound', async () => {
    vi.useFakeTimers();
    const { context, reward } = await load();
    context.unlockAudio();
    const ac = FakeAudioContext.made[0]!, osc = () => ac.sources.filter(s => s.kind === 'osc');
    reward.rewardSound('quest'); vi.advanceTimersByTime(0);
    const first = osc().length, end = Math.max(...osc().map(s => s.stopAt ?? 0));
    reward.rewardSound('gold'); vi.advanceTimersByTime(0);
    reward.rewardSound('gold'); vi.advanceTimersByTime(0);
    reward.rewardSound('item'); vi.advanceTimersByTime(0);
    expect(osc()).toHaveLength(first);                 // nothing overlaps the quest sound
    vi.runAllTimers();
    const later = osc().slice(first);
    expect(Math.min(...later.map(s => s.startAt ?? 0))).toBeGreaterThanOrEqual(end - 0.03);
    expect(later.length).toBe((await record('item')).sources.filter(s => s.kind === 'osc').length);   // the item only
  });

  it('a reward replaces the tap of the same task: one action, one sound', async () => {
    vi.useFakeTimers();
    const { context, reward, ui } = await load();
    context.unlockAudio();
    const ac = FakeAudioContext.made[0]!;
    ui.uiSound('tap'); reward.rewardSound('gold');
    vi.runAllTimers();
    expect(notes(ac)).toEqual(notes(await record('gold')));
  });

  // Review of #2358: a skip on `pointerdown` asks for the reward, the button's tap comes on `click`, a later task.
  it('a reward keeps the later tasks of the same press quiet; an error still plays, and a later press taps again', async () => {
    vi.useFakeTimers();
    const { context, reward, ui } = await load();
    context.unlockAudio();
    const ac = FakeAudioContext.made[0]!;
    reward.rewardSound('gold'); vi.advanceTimersByTime(0);
    const gold = notes(ac);
    vi.advanceTimersByTime(40);
    ui.uiSound('tap'); vi.advanceTimersByTime(0);      // the click of the skipping press
    expect(notes(ac)).toEqual(gold);
    ui.uiSound('error'); vi.advanceTimersByTime(0);
    expect(notes(ac).length).toBeGreaterThan(gold.length);
    const withError = notes(ac).length;
    vi.advanceTimersByTime(400);
    ui.uiSound('tap'); vi.advanceTimersByTime(0);      // a new press
    expect(notes(ac).length).toBeGreaterThan(withError);
  });
});
