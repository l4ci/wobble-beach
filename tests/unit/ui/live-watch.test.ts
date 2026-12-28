import { describe, expect, it } from 'vitest';
import type { WatchLook } from '@wobble/shared/protocol';
import { setLang } from '../../../src/i18n';
import { liveLine } from '../../../src/ui/screens/watch-list';
import { watchEnd } from '../../../src/ui/screens/watch-view';

const list = { state: 'ready', matches: [] } as const;
const look = (name: string): WatchLook => ({ name, country: 'DE', color: 'Rot', ball: 'classic', skin: { id: 'bumps', parts: [] } });
const looks = [look('Mia'), look('Ben')] as const;

describe('what live watching says (#2895)', () => {
  it('the live section shows the matches, or one line that says why there are none (#3081)', () => {
    const match = { id: 'a', kind: 'quick', score: [0, 0], viewers: 0, full: false, looks: [look('Mia'), look('Ben')] } as const;
    expect(liveLine({ ...list, matches: [match as never] }, true)).toBeNull();
    expect(liveLine(list, true)).toEqual({ title: 'watch.none', text: 'watch.noneText', action: 'quick' });
    expect(liveLine({ ...list, state: 'loading' }, true)).toEqual({ title: 'watch.loading' });
    expect(liveLine({ ...list, state: 'failed' }, true)).toEqual({ title: 'watch.failed', text: 'watch.failedText', action: 'retry' });
  });
  it('there is no live section without live watching, except in Purist, where nothing else is on the screen (#3081)', () => {
    expect(liveLine({ ...list, state: 'off' }, true)).toBe('hidden');
    expect(liveLine({ ...list, state: 'off' }, false)).toEqual({ title: 'watch.failed', text: 'watch.failedText', action: 'retry' });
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
