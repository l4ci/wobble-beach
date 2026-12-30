import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FeedbackRating } from '@wobble/shared/protocol';
import { ratingAskLoader } from '../../../src/app/rating-ask-load';
import { KEYS } from '../../../src/storage/keys';
import { stubDocument } from '../ui/fake-dom';

let answer: { rate(r: FeedbackRating): void } | null = null;
vi.mock('../../../src/ui/components/rating-ask', () => ({ mountRatingAsk: (_home: unknown, a: typeof answer) => { answer = a; return { remove: () => { answer = null; } }; } }));
vi.mock('../../../src/app/late-styles', () => ({ loadLateStyles: () => Promise.resolve() }));

const settle = (): Promise<void> => new Promise(resolve => { setTimeout(resolve, 20); });
/** A device one match before the first question, on the home screen of a server whose form is on. */
function setup(over: { on?: boolean; purist?: boolean } = {}) {
  const store = new Map<string, string>([[KEYS.ratingAsk, JSON.stringify({ matches: 9, days: 2, last: '2026-1-1', asked: null })]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } });
  vi.stubGlobal('location', { origin: 'https://wobble.test' });
  vi.stubEnv('VITE_API_ORIGIN', '/api');
  const fetched = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(new Response(JSON.stringify({ on: over.on ?? true }))));
  vi.stubGlobal('fetch', fetched);
  const page = { other: false, phase: 'menu', screen: 'm-step1' };
  stubDocument({ getElementById: () => ({}), querySelector: () => page.other ? {} : null });
  const shown: ((id: never) => void)[] = [], rate = vi.fn();
  const ask = ratingAskLoader(() => ({
    session: { get match() { return { phase: page.phase }; }, purist: over.purist ?? false } as never,
    router: { visible: () => page.screen as never, onShown: fn => { shown.push(fn as never); } }, rate,
  }));
  return { ask, page, rate, fetched, show: async (id: string) => { page.screen = id; for (const fn of shown) fn(id as never); await settle(); } };
}
beforeEach(() => { answer = null; });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('asks on the home screen after the match, and a face opens the form with that rating (#3096)', async () => {
  const f = setup(); f.page.phase = 'over'; f.ask.started(); f.ask.finished(); await vi.dynamicImportSettled(); await settle();
  expect(answer).toBeNull();
  f.page.phase = 'menu'; await f.show('m-step1');
  expect(answer).not.toBeNull();
  answer!.rate(5);
  expect(f.rate).toHaveBeenCalledWith(5); expect(answer).toBeNull();
  expect(f.fetched).toHaveBeenCalledTimes(1);
  expect(f.fetched.mock.calls[0]![1]).toMatchObject({ method: 'GET', credentials: 'omit' });
});
it.each(['another screen', 'a dialog or the notice of a match in progress'])('waits behind %s', async what => {
  const f = setup(); if (what === 'another screen') f.page.screen = 'm-playtest'; else f.page.other = true;
  f.ask.finished(); await vi.dynamicImportSettled(); await settle();
  expect(answer).toBeNull();
  f.page.other = false; await f.show('m-step1');
  expect(answer).not.toBeNull();
});
it('does not ask while the form is switched off, nor in Purist', async () => {
  for (const over of [{ on: false }, { purist: true }]) {
    const f = setup(over); f.ask.finished(); await vi.dynamicImportSettled(); await settle(); await f.show('m-step1');
    expect(answer).toBeNull();
  }
});
it('goes when the next match starts', async () => {
  const f = setup(); f.ask.finished(); await vi.dynamicImportSettled(); await settle();
  expect(answer).not.toBeNull();
  f.ask.started(); await settle();
  expect(answer).toBeNull();
});
