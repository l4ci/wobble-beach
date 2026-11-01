import { describe, expect, it } from 'vitest';
import { shownLevels, visibleFeatures } from '../../../src/profile/features';

describe('visibleFeatures', () => {
  it('Modus aus: alles sichtbar', () => {
    expect(visibleFeatures({ purist: false })).toEqual({ skins: true, shop: true, inventory: true, achievements: true, progression: true });
  });
  it('Puristen-Modus: nichts vom Meta-Spiel sichtbar', () => {
    expect(visibleFeatures({ purist: true })).toEqual({ skins: false, shop: false, inventory: false, achievements: false, progression: false });
  });
});

describe('shownLevels', () => {
  it('reicht die Level durch, solange Fortschritt sichtbar ist', () => {
    expect(shownLevels([7, null], visibleFeatures({ purist: false }))).toEqual([7, null]);
  });
  it('liefert [null, null] im Puristen-Modus', () => {
    expect(shownLevels([7, 3], visibleFeatures({ purist: true }))).toEqual([null, null]);
  });
});
