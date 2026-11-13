import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { ruleInputs } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';

function session() { return createAppState({ createFxState, rng: seededRng(1) }).session; }

describe('ruleInputs: the one rule-input source for play and profile', () => {
  it('reads the local settings outside online', () => {
    const s = session();
    s.mode = 'bot'; s.turbo = true; s.setsMode = 5;
    expect(ruleInputs(s)).toEqual({ mode: 'bot', custom: s.custom, turbo: true, setsMode: 5 });
  });
  it('reads the handshake rules online, never the local settings', () => {
    const s = session();
    s.mode = 'online'; s.turbo = true; s.setsMode = 5;
    s.online.rules = { mode: 'bot', custom: s.custom, turbo: false, setsMode: 3 };
    expect(ruleInputs(s)).toBe(s.online.rules);
  });
});
