import { describe, expect, it } from 'vitest';
import { arenaOf, ARENAS, fixedDaytime } from '../../../src/config/arenas';
import { DAYTIMES } from '../../../src/config/sky';
import { spawnGimmick, updateGimmicks, type GimmickType } from '../../../src/fx/gimmicks';
import { GIMMICKS } from '../../../src/fx/gimmicks/table';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { queueDraw } from './scenery-helpers';

const env = { fx: { gimmicks: true, sea: true, particles: true }, view: { x0: 0, x1: 800, y0: 0 } };

describe('arena selection and scenery', () => {
  it('resolves a fixed setting independently of the seed and replays Random from the match seed', () => {
    expect(ARENAS.map((_, i) => arenaOf(i, 100))).toEqual(ARENAS);
    expect(ARENAS.map((_, i) => arenaOf(ARENAS.length, i + ARENAS.length))).toEqual(ARENAS);
    expect(arenaOf(0, 3)).toBe('beach');
    expect(fixedDaytime(0)).toBeUndefined();
    expect(DAYTIMES.map((_, i) => fixedDaytime(i + 1))).toEqual(DAYTIMES);
  });

  it('filters live spawns by arena and never spawns a sea visitor when water is disabled', () => {
    const totals = { beach: 36, city: 10, stadium: 3, jungle: 8, snow: 6, canyon: 9, lake: 8, moon: 4, cove: 26 };
    for (const arena of ARENAS) {
      const st = createFxState(), dry = createFxState(), rng = seededRng(42);
      for (const type of Object.keys(GIMMICKS) as GimmickType[]) {
        spawnGimmick(st, rng, { ...env, arena }, type);
        spawnGimmick(dry, rng, { ...env, arena, fx: { ...env.fx, sea: false } }, type);
      }
      expect(st.gimmicks.length, arena).toBe(totals[arena]);
      expect(dry.gimmicks.map(g => g.type)).toEqual(st.gimmicks.map(g => g.type).filter(type => GIMMICKS[type].layer !== 'sea'));
    }
  });

  it('filters after seasonal substitution and removes stale visitors when switching arenas', () => {
    const st = createFxState(), rng = seededRng(42);
    queueDraw(st, 'castle');
    updateGimmicks(st, rng, { ...env, arena: 'stadium', seasons: ['halloween'] });
    expect(st.gimmicks.map(g => g.type)).toEqual(['pumpkins']);
    updateGimmicks(st, rng, { ...env, arena: 'moon' });
    expect(st.gimmicks).toHaveLength(0);
    queueDraw(st, 'plane');
    updateGimmicks(st, rng, { ...env, arena: 'canyon', seasons: ['christmas'] });
    expect(st.gimmicks).toHaveLength(0);
  });
});
