import { describe, expect, it } from 'vitest';
import { COLOR_NAMES } from '../../../src/data/colors';
import { createFxState } from '../../../src/fx/state';
import { applyColors } from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';

// #1273 decision 2: bots, tournaments and online "random" may wear pattern skins, so catalogue-wide
// draws use every colour. Seeded draws therefore shift whenever a colour joins the catalogue.
describe('random colours over the whole catalogue', () => {
  it('lets bot-vs-bot draws reach every catalogue colour, pattern skins included', () => {
    const rng = seededRng(11), app = createAppState({ createFxState, rng }), s = app.session;
    s.mode = 'bots';
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) { applyColors(app, true, rng); seen.add(s.resolvedColor[0] as string); seen.add(s.resolvedColor[1] as string); }
    expect([...seen].sort()).toEqual([...COLOR_NAMES].sort());
  });
});
