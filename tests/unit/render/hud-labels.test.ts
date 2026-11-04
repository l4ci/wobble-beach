import { describe, expect, it } from 'vitest';
import { hudLabels } from '../../../src/render/hud';

const twoHumans = { mode: '2p', twoHumans: true, levelName: 'Mittel' } as const;
const vsBot = { mode: 'bot', twoHumans: false, levelName: 'Mittel' } as const;
const bots = { mode: 'bots', twoHumans: false, levelName: 'Mittel' } as const;

describe('hudLabels', () => {
  it('hängt das Level an Seiten mit Profil', () => {
    expect(hudLabels(['Volker', 'Anna'], [7, 2], twoHumans)).toEqual(['VOLKER · LV 7', 'ANNA · LV 2']);
  });
  it('Seite ohne Profil bleibt beim Namen', () => {
    expect(hudLabels(['Volker', 'Gast'], [7, null], twoHumans)).toEqual(['VOLKER · LV 7', 'GAST']);
  });
  it('Bot trägt seinen unveränderten Namen und Schwierigkeit, Profil-Seite zeigt Level', () => {
    expect(hudLabels(['Volker', 'BeachBob'], [7, null], vsBot)).toEqual(['VOLKER · LV 7', '🤖 BeachBob (Mittel)']);
    expect(hudLabels(['Volker', 'BeachBob'], [null, null], vsBot)).toEqual(['VOLKER', '🤖 BeachBob (Mittel)']);
  });
  it('ein Level auf der Bot-Seite ändert das Bot-Label nicht', () => {
    expect(hudLabels(['Volker', 'BeachBob'], [7, 9], vsBot)[1]).toBe('🤖 BeachBob (Mittel)');
  });
  it('Bot gegen Bot zeigt beide Identitäten mit derselben tatsächlichen Schwierigkeit', () => {
    expect(hudLabels(['BeachBob', 'SandAnna'], [null, null], bots)).toEqual(['🤖 BeachBob (Mittel)', '🤖 SandAnna (Mittel)']);
    expect(hudLabels(['BeachBob', 'SandAnna'], [7, 9], { ...bots, levelName: 'Hard' })).toEqual(['🤖 BeachBob (Hard)', '🤖 SandAnna (Hard)']);
  });
});
