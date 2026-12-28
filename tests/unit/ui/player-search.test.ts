import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FriendSearchRow } from '@wobble/shared/protocol';
import type { FriendSearchResult } from '../../../src/ui/contracts/friends';
import { SEARCH_WAIT_MS, createPlayerSearch, searchable } from '../../../src/ui/components/player-search';

const row = (name: string, relation: FriendSearchRow['relation'] = 'none'): FriendSearchRow => ({ player: { publicId: name.padEnd(22, '0'), name, country: 'DE', level: 1, look: null }, relation });
const found = (...players: FriendSearchRow[]): FriendSearchResult => ({ state: 'found', players });

describe('3067 player search state', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  function setup() {
    const answers: ((r: FriendSearchResult) => void)[] = [];
    const port = vi.fn((_q: string) => new Promise<FriendSearchResult>(resolve => { answers.push(resolve); }));
    const changed = vi.fn(), search = createPlayerSearch(port, changed);
    const pause = () => vi.advanceTimersByTimeAsync(SEARCH_WAIT_MS);
    const answer = async (i: number, r: FriendSearchResult) => { answers[i]!(r); await vi.advanceTimersByTimeAsync(0); };
    return { search, port, changed, pause, answer };
  }

  it('AC-1 asks once, with the trimmed text, after the typing pauses', async () => {
    const s = setup();
    s.search.type('ma'); await vi.advanceTimersByTimeAsync(SEARCH_WAIT_MS - 1);
    s.search.type(' mal '); await vi.advanceTimersByTimeAsync(SEARCH_WAIT_MS - 1);
    expect(s.port).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(s.port).toHaveBeenCalledExactlyOnceWith('mal');
    expect(s.search.view().status).toBe('loading');
    await s.answer(0, found(row('Mala')));
    expect(s.search.view()).toMatchObject({ text: ' mal ', status: 'ready', players: [row('Mala')] });
  });
  it.each([['m', false], ['ma', true], ['龙王', true], ['#', false], ['#123', false], ['#1234', true], ['Max#', false], ['Max#12', false], ['Max#1234', true], ['Max#12a', true], ['  m ', false]])('AC-2 %s can find somebody: %s', async (text, can) => {
    expect(searchable(text)).toBe(can);
    const s = setup();
    s.search.type(text); await s.pause();
    expect(s.port).toHaveBeenCalledTimes(can ? 1 : 0);
    expect(s.search.view().status).toBe(can ? 'loading' : 'short');
  });
  it('drops an answer that a newer text, or an emptied field, has overtaken', async () => {
    const s = setup();
    s.search.type('mal'); await s.pause();
    s.search.type('malo'); await s.pause();
    await s.answer(1, found(row('Malou')));
    await s.answer(0, found(row('Mala')));
    expect(s.search.view().players).toEqual([row('Malou')]);
    s.search.type('mali'); await s.pause();
    s.search.clear();
    await s.answer(2, found(row('Malik')));
    expect(s.search.view()).toEqual({ text: '', status: 'idle', players: [] });
  });
  it('keeps the last players while the next search runs, and drops them after a failed one', async () => {
    const s = setup();
    s.search.type('mal'); await s.pause(); await s.answer(0, found(row('Mala')));
    s.search.type('mala');
    expect(s.search.view()).toMatchObject({ status: 'loading', players: [row('Mala')] });
    await s.pause(); await s.answer(1, { state: 'offline' });
    expect(s.search.view()).toEqual({ text: 'mala', status: 'offline', players: [] });
  });
  it('AC-7 says limited and offline, and go() asks again at once', async () => {
    const s = setup();
    s.search.type('mal'); await s.pause(); await s.answer(0, { state: 'limited' });
    expect(s.search.view().status).toBe('limited');
    s.search.go();
    expect(s.port).toHaveBeenCalledTimes(2);
    expect(s.search.view().status).toBe('loading');
    await s.answer(1, found());
    expect(s.search.view()).toMatchObject({ status: 'ready', players: [] });
  });
  it('go() during the pause asks once, not again when the pause ends', async () => {
    const s = setup();
    s.search.type('mal'); s.search.go(); await s.pause();
    expect(s.port).toHaveBeenCalledOnce();
  });
  it('AC-3 relate() changes the row of that player only', async () => {
    const s = setup();
    s.search.type('mal'); await s.pause(); await s.answer(0, found(row('Mala'), row('Malik')));
    s.search.relate(row('Malik').player.publicId, 'outgoing');
    expect(s.search.view().players).toEqual([row('Mala'), row('Malik', 'outgoing')]);
  });
  it('an identity change empties the search', async () => {
    const s = setup();
    s.search.type('mal'); await s.pause(); await s.answer(0, { state: 'stale' });
    expect(s.search.view()).toEqual({ text: '', status: 'idle', players: [] });
  });
});
