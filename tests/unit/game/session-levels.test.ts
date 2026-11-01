import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { newGame } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
import { newProfileStats } from '../../../src/profile/model';
import type { Profile } from '../../../src/storage/types';

const profile = (id: string): Profile => ({ id, name: id, color: 'Orange', device: 'auto', ball: 'random', country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps'] });

function setup(mode: 'bot' | '2p' | 'bots', profiles: [Profile | null, Profile | null]) {
  const app = createAppState({ rng: seededRng(1), ballStyleCount: 3 });
  app.session.mode = mode;
  app.session.stats = { a: { ...newProfileStats(), xp: 1600 }, b: { ...newProfileStats(), xp: 99 } };
  newGame(app, { rng: seededRng(1), ballStyleCount: 3, profileOf: (i) => profiles[i] });
  return app.session.playerLevels;
}

describe('newGame setzt playerLevels aus dem Profil der Seite', () => {
  it('Coop mit zwei Profilen: Level aus den jeweiligen XP', () => {
    expect(setup('2p', [profile('a'), profile('b')])).toEqual([5, 1]);
  });
  it('Gast und Bot-Seite bleiben null', () => {
    expect(setup('bot', [profile('a'), null])).toEqual([5, null]);
    expect(setup('2p', [null, profile('b')])).toEqual([null, 1]);
    expect(setup('bots', [null, null])).toEqual([null, null]);
  });
});
