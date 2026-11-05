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
  it('Seite ohne Profil: neutrale Flagge, kein erfundenes Level', () => {
    expect(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], twoHumans, on)).toEqual(['🇩🇪 Volker (Lv 7)', '🏳️ Gast (Lv —)']);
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
