import { describe, expect, it } from 'vitest';
import { shownDaytime, shownFx, visibleFeatures } from '../../../src/profile/features';
import { DAYTIMES } from '../../../src/data/daytime';

describe('visibleFeatures', () => {
  it('hides daytime variation locally in Purist mode', () => {
    expect(visibleFeatures({ purist: true })).toMatchObject({ daytimeVariation: false });
    expect(visibleFeatures({ purist: false })).toMatchObject({ daytimeVariation: true });
  });
  it('Modus aus: alles sichtbar', () => {
    expect(visibleFeatures({ purist: false })).toEqual({ skins: true, shop: true, inventory: true, achievements: true, replays: true, progression: true, daytimeVariation: true, accountNudges: true, reactions: true, quests: true, gimmicks: true, career: true });
  });
  it('Puristen-Modus: nichts vom Meta-Spiel sichtbar', () => {
    expect(visibleFeatures({ purist: true })).toEqual({ skins: false, shop: false, inventory: false, achievements: false, replays: false, progression: false, daytimeVariation: false, accountNudges: false, reactions: false, quests: false, gimmicks: false, career: false });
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
describe('shownFx', () => {
  const fx = { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: true, fps: false };
  it('switches gimmicks off in Purist and keeps the stored flags', () => {
    expect(shownFx(fx, visibleFeatures({ purist: true }))).toEqual({ ...fx, gimmicks: false });
    expect(fx.gimmicks).toBe(true);
  });
  it('passes the flags through outside Purist', () => {
    expect(shownFx(fx, visibleFeatures({ purist: false }))).toEqual(fx);
  });
  it('keeps a stored off choice off outside Purist', () => {
    expect(shownFx({ ...fx, gimmicks: false }, visibleFeatures({ purist: false })).gimmicks).toBe(false);
  });
});
