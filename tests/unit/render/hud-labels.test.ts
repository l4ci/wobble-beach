import type { ParticipantLabel } from '../../../src/profile/participant-label';
import { describe, expect, it } from 'vitest';
import { hudLabels } from '../../../src/render/hud';

/** Mark as a token, so one string shows mark and text: `[DE] Volker (Lv 7)`, `[bot] Bob (Mittel)`. */
const show = (labels: readonly ParticipantLabel[]): string[] => labels.map(({ mark, text }) => (mark ? `[${mark.kind === 'bot' ? 'bot' : mark.code}] ` : '') + text);

const twoHumans = { mode: '2p', twoHumans: true, level: 1 } as const;
const vsBot = { mode: 'bot', twoHumans: false, level: 1 } as const;
const bots = { mode: 'bots', twoHumans: false, level: 1 } as const;
const on = true, purist = false;

describe('hudLabels', () => {
  it('Mensch: Flagge, Name unverändert, Level', () => {
    expect(show(hudLabels(['Volker', 'Anna'], [7, 2], ['DE', 'AT'], twoHumans, on))).toEqual(['[DE] Volker (Lv 7)', '[AT] Anna (Lv 2)']);
  });
  it('Turnier: Seite ohne Profil behält neutrale Flagge', () => {
    expect(show(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], { ...twoHumans, mode: 'tournament' }, on))).toEqual(['[DE] Volker (Lv 7)', '[XX] Gast (Lv —)']);
  });
  it('Lokal 2P: ein Gast blendet Flagge und Level bei beiden aus', () => {
    expect(show(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], twoHumans, on))).toEqual(['Volker', 'Gast']);
    expect(show(hudLabels(['Gast', 'Volker'], [null, 7], [null, 'DE'], twoHumans, on))).toEqual(['Gast', 'Volker']);
  });
  it('Online und Turnier behalten den Platzhalter', () => {
    expect(show(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], { mode: 'online', twoHumans: true, level: 1 }, on))).toEqual(['[DE] Volker (Lv 7)', '[XX] Gast (Lv —)']);
    expect(show(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], { mode: 'tournament', twoHumans: true, level: 1 }, on))).toEqual(['[DE] Volker (Lv 7)', '[XX] Gast (Lv —)']);
  });
  it('Bot-Match: Mensch ohne Profil zeigt nur den Namen', () => {
    expect(show(hudLabels(['Gast', 'BeachBob'], [null, null], [null, null], vsBot, on))).toEqual(['Gast', '[bot] BeachBob (Mittel)']);
  });
  it('Wiedergabe behält die neutrale Flagge (#283), auch ohne Level', () => {
    expect(show(hudLabels(['Volker', 'Anna'], [null, null], [null, null], twoHumans, false, true))).toEqual(['[XX] Volker', '[XX] Anna']);
    expect(show(hudLabels(['Volker', 'BeachBob'], [null, null], [null, null], vsBot, false, true))).toEqual(['[XX] Volker', '[bot] BeachBob (Mittel)']);
  });
  it('Purist blendet nur das Level aus, nicht die Flagge', () => {
    expect(show(hudLabels(['Volker', 'Anna'], [7, 2], ['DE', 'AT'], twoHumans, purist))).toEqual(['[DE] Volker', '[AT] Anna']);
  });
  it('Bot: Roboter und Schwierigkeit, nie Flagge oder Level', () => {
    expect(show(hudLabels(['Volker', 'BeachBob'], [7, 9], ['DE', 'FR'], vsBot, on))).toEqual(['[DE] Volker (Lv 7)', '[bot] BeachBob (Mittel)']);
  });
  it('Bot gegen Bot: beide mit tatsächlicher Schwierigkeit', () => {
    expect(show(hudLabels(['BeachBob', 'SandAnna'], [7, 9], ['DE', 'FR'], { ...bots, level: 2 }, on))).toEqual(['[bot] BeachBob (Schwer)', '[bot] SandAnna (Schwer)']);
  });
});
