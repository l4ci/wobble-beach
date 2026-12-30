import { describe, expect, it, vi } from 'vitest';
import type { FeedbackRating } from '@wobble/shared/protocol';
import { ASK_AFTER_DAYS, ASK_AFTER_MATCHES, ASK_PAUSE_DAYS, createRatingAsk, noteRated } from '../../../src/app/rating-ask';
import { KEYS } from '../../../src/storage/keys';

/** A device whose player stands on a free home screen, with a server that takes messages, unless the test says otherwise. */
function make(over: { stored?: string; open?: boolean | null; wanted?: boolean; full?: boolean; loads?: boolean } = {}) {
  const store = new Map<string, string>(over.stored === undefined ? [] : [[KEYS.ratingAsk, over.stored]]);
  let now = new Date(2026, 11, 1, 12), home = true, hold: Promise<void> = Promise.resolve(), tap: { rate(r: FeedbackRating): void; later(): void } | null = null;
  const removed = vi.fn(), rate = vi.fn(), open = vi.fn(async () => { await hold; return over.open === undefined ? true : over.open; });
  const kv = { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => { if (over.full) throw new Error('full'); store.set(k, v); } };
  const page = () => createRatingAsk({
    kv, now: () => now, open, wanted: () => over.wanted ?? true, free: () => home, rate,
    load: () => over.loads === false ? Promise.reject(new Error('offline')) : Promise.resolve(answer => { tap = answer; return { remove: () => { tap = null; removed(); } }; }),
  });
  const ask = { now: page() };
  return {
    kv, open, rate, removed, shown: () => tap !== null, tap: () => tap!, record: () => store.get(KEYS.ratingAsk),
    reload: () => { tap = null; ask.now = page(); }, setHome: (on: boolean) => { home = on; }, days: (n: number) => { now = new Date(now.getTime() + n * 86_400_000); },
    block: () => { let go = (): void => {}; hold = new Promise(resolve => { go = resolve; }); return () => { go(); }; },
    ask: () => ask.now, play: async (n = 1) => { for (let i = 0; i < n; i++) { ask.now.started(); await ask.now.finished(); } },
    /** Ten matches on two days: the last one makes the question due. */
    async due() { await this.play(ASK_AFTER_MATCHES - 1); this.days(1); await this.play(); },
  };
}

it('asks for the first time after 10 finished matches on 2 days, and again after 120 days at the earliest (approved design)', () => {
  expect([ASK_AFTER_MATCHES, ASK_AFTER_DAYS, ASK_PAUSE_DAYS]).toEqual([10, 2, 120]);
});

describe('when the card comes (#3096)', () => {
  it('comes with the tenth match on a second day, not before, and asks the server only then', async () => {
    const d = make();
    await d.play(9); d.days(1);
    expect(d.shown()).toBe(false); expect(d.open).not.toHaveBeenCalled();
    await d.play();
    expect(d.shown()).toBe(true); expect(d.open).toHaveBeenCalledTimes(1);
  });
  it('does not come on the first day, however many matches were played', async () => {
    const d = make(); await d.play(30);
    expect(d.shown()).toBe(false);
    d.days(1); await d.play();
    expect(d.shown()).toBe(true);
  });
  it('counts across visits', async () => {
    const d = make(); await d.play(6); d.reload(); await d.play(3); d.days(1); d.reload(); await d.play();
    expect(d.shown()).toBe(true);
  });
  it('starts over with an unreadable record', async () => {
    for (const stored of ['{', '[]', 'null', '{"matches":"99","days":-4,"last":7,"asked":"x"}']) {
      const d = make({ stored }); await d.play(9);
      expect(d.shown(), stored).toBe(false);
      d.days(1); await d.play();
      expect(d.shown(), stored).toBe(true);
    }
  });
  it('waits for the home screen: not over a result, a bracket or another question', async () => {
    const d = make(); d.setHome(false); await d.due();
    expect(d.shown()).toBe(false);
    d.setHome(true); d.ask().homeShown();
    expect(d.shown()).toBe(true);
  });
  it.each([[false, 'the form is switched off'], [null, 'the server gave no answer']])('stays away when the server says %s: %s', async (open, _why) => {
    const d = make({ open }); await d.due(); d.ask().homeShown();
    expect(d.shown()).toBe(false);
    expect(d.record()).not.toContain('"asked":1');
  });
  it('stays away where the player wants no prompts (Purist), without a request', async () => {
    const d = make({ wanted: false }); await d.due();
    expect(d.shown()).toBe(false); expect(d.open).not.toHaveBeenCalled();
  });
  it('comes after the next match when its code did not load', async () => {
    const d = make({ loads: false }); await d.due();
    expect(d.shown()).toBe(false);
  });
});

describe('during a match (#3096)', () => {
  it('goes with the next match', async () => {
    const d = make(); await d.due();
    d.ask().started();
    expect(d.shown()).toBe(false); expect(d.removed).toHaveBeenCalledTimes(1);
  });
  it('does not come when a new match began before the server answered', async () => {
    const d = make(); await d.play(9); d.days(1);
    const go = d.block(), late = d.ask().finished();
    d.ask().started(); go(); await late; d.ask().homeShown();
    expect(d.shown()).toBe(false);
  });
  it('asks after a later match when the player never came to the home screen in between', async () => {
    const d = make(); d.setHome(false); await d.due(); d.ask().started(); d.setHome(true); d.ask().homeShown();
    expect(d.shown()).toBe(false);
    await d.play();
    expect(d.shown()).toBe(true);
  });
});

describe('after the question (#3096)', () => {
  it('opens the form with the tapped face and goes', async () => {
    const d = make(); await d.due(); d.tap().rate(4);
    expect(d.rate).toHaveBeenCalledWith(4); expect(d.shown()).toBe(false);
  });
  it.each(['a face', 'Not now', 'no answer'])('%s: rests for 120 days, also after a reload', async how => {
    const d = make(); await d.due();
    if (how === 'a face') d.tap().rate(2); else if (how === 'Not now') d.tap().later();
    d.reload(); d.days(119); await d.play(12);
    expect(d.shown()).toBe(false);
    d.days(1); await d.play();
    expect(d.shown()).toBe(true);
  });
  it('rests within the page on a device that cannot store', async () => {
    const d = make({ full: true }); await d.due(); expect(d.shown()).toBe(true);
    d.tap().later(); await d.play(5);
    expect(d.shown()).toBe(false);
  });
  it('rests after a rating the player sent without being asked, and takes a card away that still stands', async () => {
    const d = make(); await d.due();
    d.days(1); noteRated(d.kv, new Date(2026, 11, 3, 12)); d.ask().homeShown();
    expect(d.shown()).toBe(false);
    const fresh = make(); noteRated(fresh.kv, new Date(2026, 11, 1, 12)); await fresh.due();
    expect(fresh.shown()).toBe(false);
  });
});
