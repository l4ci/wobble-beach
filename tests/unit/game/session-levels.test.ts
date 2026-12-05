import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { newGame } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
import { newProfileStats } from '../../../src/profile/model';
import type { Profile } from '../../../src/config/types';

const profile = (id: string): Profile => ({ id, name: id, color: 'Orange', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'] });

function setup(mode: 'bot' | '2p' | 'bots', profiles: [Profile | null, Profile | null]) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = mode;
  app.session.devs = ['wasd', 'arrows'];
  app.session.stats = { a: { ...newProfileStats(), xp: 1600 }, b: { ...newProfileStats(), xp: 99 } };
  newGame(app, { rng: seededRng(1), profileOf: (i) => profiles[i] });
  return app.session.playerLevels;
}
function countries(mode: 'bot' | '2p', profiles: [Profile | null, Profile | null]) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = mode; app.session.devs = ['wasd', 'arrows'];
  newGame(app, { rng: seededRng(1), profileOf: (i) => profiles[i] });
  return app.session.playerCountries;
}
describe('newGame setzt playerCountries aus dem Profil der Seite', () => {
  it('jede Seite zeigt ihr eigenes Land; Gast bleibt null', () => {
    expect(countries('2p', [{ ...profile('a'), country: 'AT' }, { ...profile('b'), country: 'FR' }])).toEqual(['AT', 'FR']);
    expect(countries('bot', [profile('a'), null])).toEqual(['DE', null]);
  });
});

describe('newGame setzt playerLevels aus dem Profil der Seite', () => {
  it('Coop mit zwei Profilen: Level aus den jeweiligen XP', () => {
    expect(setup('2p', [profile('a'), profile('b')])).toEqual([5, 1]);
  });
  it('liest die Server-XP, solange die Wirtschaft des Profils live ist (#1983)', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    app.session.mode = '2p'; app.session.devs = ['wasd', 'arrows'];
    app.session.stats = { a: { ...newProfileStats(), xp: 1600 }, b: { ...newProfileStats(), xp: 1600 } };
    newGame(app, { rng: seededRng(1), profileOf: i => [profile('a'), profile('b')][i], serverEconomy: id => (id === 'a' ? { gold: 0, xp: 99 } : null) });
    expect(app.session.playerLevels).toEqual([1, 5]);
  });
  it('Gast und Bot-Seite bleiben null', () => {
    expect(setup('bot', [profile('a'), null])).toEqual([5, null]);
    expect(setup('2p', [null, profile('b')])).toEqual([null, 1]);
    expect(setup('bots', [null, null])).toEqual([null, null]);
  });
});

describe('newGame leert lastAwards (#73 AC-5)', () => {
  it('Award des vorigen Spiels ist beim neuen Spiel weg', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    expect(app.session.lastAwards).toEqual([null, null]);
    const award = { name: 'a', xp: 100, gold: 0, xpBefore: 0, xpAfter: 100 };
    (app.session as { lastAwards: unknown }).lastAwards = [award, null];
    newGame(app, { rng: seededRng(1), profileOf: () => null });
    expect(app.session.lastAwards).toEqual([null, null]);
  });
});
