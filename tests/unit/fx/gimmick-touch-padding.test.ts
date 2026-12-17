import { expect, it } from 'vitest';
import type { Gimmick } from '../../../src/config/gimmick-state';
import { sceneFx } from '../../../src/fx/scene-fx';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';

const fx = { gimmicks: true, sea: true, particles: false, clouds: false, sun: false, shadows: false, fps: false, screenShake: true };
const env = { fx, viewY0: 0, phase: 'menu', ball: { x: 700, y: 100 }, ballR: 20, blobs: [], clouds: [] };
const base = { x: 300, dir: 1, t: 120, done: false };

it.each(['clam', 'starfish', 'hermitCrab', 'octopus'] as const)('%s accepts a five-CSS-pixel touch halo but not the same mouse miss', type => {
  for (const viewScale of [.5, 1]) {
    const st = createFxState();
    const g: Gimmick = type === 'clam' ? { ...base, type, y: 565, opening: 0, pearl: false }
      : type === 'starfish' ? { ...base, type, y: 565, turn: 0, angle: 0 }
        : type === 'hermitCrab' ? { ...base, type, y: 565, v: .22, hiding: 0 }
          : { ...base, type, y: 460 };
    st.gimmicks.push(g);
    // Literal existing body radii; the octopus point is beside its waterline base.
    const radius = type === 'clam' ? 24 : type === 'starfish' ? 25 : type === 'hermitCrab' ? 22 : 9;
    const x = g.x + radius + 5 / viewScale, y = g.y - (type === 'clam' ? 6 : type === 'hermitCrab' ? 4 : 0);
    const resting = JSON.stringify(g);
    sceneFx(st, seededRng(4), { ...env, viewScale, pointerType: 'mouse' }, x, y, false);
    expect(JSON.stringify(g)).toBe(resting);
    sceneFx(st, seededRng(4), { ...env, viewScale, pointerType: 'touch' }, x, y, false);
    expect(g).toMatchObject(type === 'clam' ? { opening: 1 } : type === 'starfish' ? { turn: 1 } : type === 'hermitCrab' ? { hiding: 1 } : { sink: 0 });
  }
});

it('extends the octopus touch halo below its waterline base', () => {
  for (const viewScale of [.5, 1]) {
    const st = createFxState();
    const g: Gimmick = { ...base, type: 'octopus', y: 460 };
    st.gimmicks.push(g);
    sceneFx(st, seededRng(4), { ...env, viewScale, pointerType: 'mouse' }, g.x, g.y + 5 / viewScale, false);
    expect(g).not.toHaveProperty('sink');
    sceneFx(st, seededRng(4), { ...env, viewScale, pointerType: 'touch' }, g.x, g.y + 5 / viewScale, false);
    expect(g).toHaveProperty('sink', 0);
  }
});
