import { describe, expect, it } from 'vitest';
import type { WatchLook } from '@wobble/shared/protocol';
import { setLang } from '../../../src/i18n';
import { liveLine, keepOrder } from '../../../src/ui/screens/watch-list';
import { watchTab } from '../../../src/ui/screens/replays';
import { watchEnd } from '../../../src/ui/screens/watch-view';

const list = { state: 'ready', matches: [] } as const;
const look = (name: string): WatchLook => ({ name, country: 'DE', color: 'Rot', ball: 'classic', skin: { id: 'bumps', parts: [] } });
const looks = [look('Mia'), look('Ben')] as const;

describe('what live watching says (#2895)', () => {
  it('the Live tab shows the matches, or one line that says why there are none (#3081)', () => {
    const match = { id: 'a', kind: 'quick', score: [0, 0], viewers: 0, full: false, looks: [look('Mia'), look('Ben')] } as const;
    expect(liveLine({ ...list, matches: [match as never] })).toBeNull();
    expect(liveLine(list)).toEqual({ title: 'watch.none', text: 'watch.noneText', action: 'quick' });
    expect(liveLine({ ...list, state: 'loading' })).toEqual({ title: 'watch.loading' });
    expect(liveLine({ ...list, state: 'failed' })).toEqual({ title: 'watch.failed', text: 'watch.failedText', action: 'retry' });
  });
  it('Watch opens on Live only while a match runs (#3081)', () => {
    expect(watchTab({ state: 'ready', running: 2 })).toBe('live');
    expect(watchTab({ state: 'ready', running: 0 })).toBe('replays');
    for (const state of ['loading', 'failed', 'off'] as const) expect(watchTab({ state, running: 2 }), state).toBe('replays');
    expect(watchTab(undefined), 'no live watching in this build').toBe('replays');
  });
  it('the end names a winner only for a match played to its last point, and offers a retry only for a lost connection', () => {
    setLang('de');
    expect(watchEnd({ phase: 'over', looks, rematch: false, winner: 1 })).toEqual({ title: 'Ben gewinnt!', text: '', retry: false });
    expect(watchEnd({ phase: 'over', looks, rematch: false, winner: null })).toEqual({ title: 'Match beendet', text: 'Das Match endete vorzeitig.', retry: false });
    expect(watchEnd({ phase: 'unavailable', looks, rematch: false, winner: null })).toMatchObject({ title: 'Nicht mehr live', retry: false });
    expect(watchEnd({ phase: 'lost', looks: null, rematch: false, winner: null })).toMatchObject({ title: 'Verbindung verloren', retry: true });
    for (const phase of ['connecting', 'live', 'waiting'] as const) expect(watchEnd({ phase, looks, rematch: false, winner: null }), phase).toBeNull();
  });
  it('the end says that a rematch shows too, as long as the players are together', () => {
    setLang('de');
    const again = 'Spielen die beiden noch einmal, siehst du auch das.';
    expect(watchEnd({ phase: 'over', looks, rematch: true, winner: 1 })).toMatchObject({ title: 'Ben gewinnt!', text: again });
    expect(watchEnd({ phase: 'over', looks, rematch: true, winner: null })).toMatchObject({ title: 'Match beendet', text: `Das Match endete vorzeitig. ${again}` });
  });
});

it('new numbers move no row: known matches keep their order, a new one goes below them (#3261)', () => {
  expect(keepOrder([], ['a', 'b'])).toEqual(['a', 'b']);
  expect(keepOrder(['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['a', 'b', 'c']);
  expect(keepOrder(['a', 'b', 'c'], ['n', 'c', 'a', 'b'])).toEqual(['a', 'b', 'c', 'n']);
  // The large match is the first one: it ends, and the next one moves up, not the one with the most viewers.
  expect(keepOrder(['a', 'b', 'c'], ['c', 'b'])).toEqual(['b', 'c']);
});
