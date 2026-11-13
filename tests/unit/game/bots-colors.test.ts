import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { applyColors } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';

describe('Bot vs Bot Farben', () => {
  it('würfelt beide Bots zufällig, ohne die gespeicherten Farbwahlen zu ändern', () => {
    const rng = seededRng(7);
    const app = createAppState({ createFxState, rng });
    const s = app.session;
    s.playerColor = 'Blau'; s.botColorChoice = 'Rot'; s.mode = 'bots';
    const seen = [new Set<string>(), new Set<string>()];
    for (let i = 0; i < 40; i++) {
      applyColors(app, true, rng);
      expect(s.resolvedColor[0]).not.toBe(s.resolvedColor[1]);
      seen[0].add(s.resolvedColor[0] as string); seen[1].add(s.resolvedColor[1] as string);
    }
    expect(seen[0].size).toBeGreaterThan(1);
    expect(seen[1].size).toBeGreaterThan(1);
    expect(s.playerColor).toBe('Blau');
    expect(s.botColorChoice).toBe('Rot');
  });

  it('respektiert die Farbwahl in anderen Modi', () => {
    const rng = seededRng(7);
    const app = createAppState({ createFxState, rng });
    const s = app.session;
    s.playerColor = 'Blau'; s.botColorChoice = 'Rot'; s.mode = '2p';
    applyColors(app, true, rng);
    expect(s.resolvedColor).toEqual(['Blau', 'Rot']);
  });
});
