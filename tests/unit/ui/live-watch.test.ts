import { describe, expect, it } from 'vitest';
import type { WatchLook } from '@wobble/shared/protocol';
import { setLang } from '../../../src/i18n';
import { liveStripText } from '../../../src/ui/components/live-strip';
import { watchEnd } from '../../../src/ui/screens/watch-view';

const list = { state: 'ready', running: 0, matches: [], full: false, offered: true } as const;
const look = (name: string): WatchLook => ({ name, country: 'DE', color: 'Rot', ball: 'classic', skin: { id: 'bumps', parts: [] } });
const looks = [look('Mia'), look('Ben')] as const;

describe('what live watching says (#2895)', () => {
  it('the strip names the number, or why there is none', () => {
    setLang('de');
    expect(liveStripText({ ...list, running: 4 })).toBe('4 Matches laufen');
    expect(liveStripText({ ...list, running: 1 })).toBe('1 Match läuft');
    expect(liveStripText(list)).toBe('Gerade läuft kein Match');
    expect(liveStripText({ ...list, state: 'loading' })).toBe('Suche laufende Matches …');
    expect(liveStripText({ ...list, state: 'failed' })).toBe('Gerade nicht erreichbar');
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
