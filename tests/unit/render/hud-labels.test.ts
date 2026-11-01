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
  it('Bot-Label bleibt unverändert, Profil-Seite zeigt Level', () => {
    expect(hudLabels(['Volker', 'Bot'], [7, null], vsBot)).toEqual(['VOLKER · LV 7', 'BOT · Mittel']);
    expect(hudLabels(['Volker', 'Bot'], [null, null], vsBot)).toEqual(['VOLKER', 'BOT · Mittel']);
  });
  it('ein Level auf der Bot-Seite ändert das Bot-Label nicht', () => {
    expect(hudLabels(['Volker', 'Bot'], [7, 9], vsBot)[1]).toBe('BOT · Mittel');
  });
  it('Bot gegen Bot unverändert', () => {
    expect(hudLabels(['BOT 1', 'BOT 2'], [null, null], bots)).toEqual(['BOT 1', 'BOT 2 · Mittel']);
  });
});
