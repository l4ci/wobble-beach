import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { assignSkins, DEFAULT_SKIN } from '../../../src/game/skins';
import { seededRng } from '../../../src/sim/rng';
import type { Profile } from '../../../src/storage/types';

describe('assignSkins', () => {
  it('side 0 gets the profile skin, side without profile gets the default', () => {
    const app = createAppState({ rng: seededRng(1), ballStyleCount: 3 });
    const skin = { id: 'plain', parts: ['cap'] };
    const prof = { skin } as Profile;
    assignSkins(app, i => (i === 0 ? prof : null));
    expect(app.session.skins[0]).toEqual(skin);
    expect(app.session.skins[1]).toEqual(DEFAULT_SKIN);
  });
  it('starts with default skins', () => {
    const app = createAppState({ rng: seededRng(1), ballStyleCount: 3 });
    expect(app.session.skins).toEqual([DEFAULT_SKIN, DEFAULT_SKIN]);
    expect(app.session.skins[0]).not.toBe(app.session.skins[1]);
  });
});
