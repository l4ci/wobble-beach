import { describe, expect, it } from 'vitest';
import { hudLabels } from '../../../src/render/hud';

const twoHumans = { mode: '2p', twoHumans: true, level: 1 } as const;
const vsBot = { mode: 'bot', twoHumans: false, level: 1 } as const;
const bots = { mode: 'bots', twoHumans: false, level: 1 } as const;
const on = true, purist = false;

describe('hudLabels', () => {
  it('Mensch: Flagge, Name unverändert, Level', () => {
    expect(hudLabels(['Volker', 'Anna'], [7, 2], ['DE', 'AT'], twoHumans, on)).toEqual(['🇩🇪 Volker (Lv 7)', '🇦🇹 Anna (Lv 2)']);
  });
  it('Turnier: Seite ohne Profil behält neutrale Flagge', () => {
    expect(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], { ...twoHumans, mode: 'tournament' }, on)).toEqual(['🇩🇪 Volker (Lv 7)', '🏳️ Gast (Lv —)']);
  });
  it('Lokal 2P: ein Gast blendet Flagge und Level bei beiden aus', () => {
    expect(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], twoHumans, on)).toEqual(['Volker', 'Gast']);
    expect(hudLabels(['Gast', 'Volker'], [null, 7], [null, 'DE'], twoHumans, on)).toEqual(['Gast', 'Volker']);
  });
  it('Online und Turnier behalten den Platzhalter', () => {
    expect(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], { mode: 'online', twoHumans: true, level: 1 }, on)).toEqual(['🇩🇪 Volker (Lv 7)', '🏳️ Gast (Lv —)']);
    expect(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], { mode: 'tournament', twoHumans: true, level: 1 }, on)).toEqual(['🇩🇪 Volker (Lv 7)', '🏳️ Gast (Lv —)']);
  });
  it('Bot-Match: Mensch ohne Profil zeigt nur den Namen', () => {
    expect(hudLabels(['Gast', 'BeachBob'], [null, null], [null, null], vsBot, on)).toEqual(['Gast', '🤖 BeachBob (Mittel)']);
  });
  it('Wiedergabe behält die neutrale Flagge (#283), auch ohne Level', () => {
    expect(hudLabels(['Volker', 'Anna'], [null, null], [null, null], twoHumans, false, true)).toEqual(['🏳️ Volker', '🏳️ Anna']);
    expect(hudLabels(['Volker', 'BeachBob'], [null, null], [null, null], vsBot, false, true)).toEqual(['🏳️ Volker', '🤖 BeachBob (Mittel)']);
  });
  it('Purist blendet nur das Level aus, nicht die Flagge', () => {
    expect(hudLabels(['Volker', 'Anna'], [7, 2], ['DE', 'AT'], twoHumans, purist)).toEqual(['🇩🇪 Volker', '🇦🇹 Anna']);
  });
  it('Bot: Roboter und Schwierigkeit, nie Flagge oder Level', () => {
    expect(hudLabels(['Volker', 'BeachBob'], [7, 9], ['DE', 'FR'], vsBot, on)).toEqual(['🇩🇪 Volker (Lv 7)', '🤖 BeachBob (Mittel)']);
  });
  it('Bot gegen Bot: beide mit tatsächlicher Schwierigkeit', () => {
    expect(hudLabels(['BeachBob', 'SandAnna'], [7, 9], ['DE', 'FR'], { ...bots, level: 2 }, on)).toEqual(['🤖 BeachBob (Schwer)', '🤖 SandAnna (Schwer)']);
  });
});
