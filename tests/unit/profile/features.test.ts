import { describe, expect, it } from 'vitest';
import { shownDaytime, shownLevels, visibleFeatures } from '../../../src/profile/features';
import { DAYTIMES } from '../../../src/data/daytime';

describe('visibleFeatures', () => {
  it('hides daytime variation locally in Purist mode', () => {
    expect(visibleFeatures({ purist: true })).toMatchObject({ daytimeVariation: false });
    expect(visibleFeatures({ purist: false })).toMatchObject({ daytimeVariation: true });
  });
  it('Modus aus: alles sichtbar', () => {
    expect(visibleFeatures({ purist: false })).toEqual({ skins: true, shop: true, inventory: true, achievements: true, replays: true, progression: true, daytimeVariation: true, accountNudges: true });
  });
  it('Puristen-Modus: nichts vom Meta-Spiel sichtbar', () => {
    expect(visibleFeatures({ purist: true })).toEqual({ skins: false, shop: false, inventory: false, achievements: false, replays: false, progression: false, daytimeVariation: false, accountNudges: false });
  });
});

describe('shownDaytime', () => {
  it.each(DAYTIMES)('shows noon for underlying %s only while Purist is active', daytime => {
    const settings = { purist: false };
    expect(shownDaytime(daytime, visibleFeatures(settings))).toBe(daytime);
    settings.purist = true;
    expect(shownDaytime(daytime, visibleFeatures(settings))).toBe('noon');
    settings.purist = false;
    expect(shownDaytime(daytime, visibleFeatures(settings))).toBe(daytime);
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
