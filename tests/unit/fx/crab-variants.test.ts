import { describe, expect, it } from 'vitest';
import { spawnGimmick, updateGimmicks } from '../../../src/fx/gimmicks';
import { createFxState } from '../../../src/fx/state';
import { sequenceRng } from '../../../src/sim/rng';
import { drawCrab } from '../../../src/render/gimmicks/crab';
import { recordingCanvas } from './recording-canvas';

const env = { fx: { gimmicks: true, sea: true, particles: false }, view: { x0: 0, x1: 800, y0: 0 } };
const spawn = (roll: number, type: 'crab' | 'partyCrab' = 'crab') => {
  const st = createFxState(); st.scenery.hold = true;
  spawnGimmick(st, sequenceRng([.2, .5, .5, roll]), env, type);
  return st;
};

describe('crab colour variants', () => {
  it('keeps red most common, the three coloured crabs rarer and gold very rare', () => {
    const counts: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      const g = spawn((i + .5) / 1000).gimmicks[0]!;
      const variant = 'variant' in g ? String(g.variant) : 'missing';
      counts[variant] = (counts[variant] ?? 0) + 1;
    }
    expect(counts).toEqual({ red: 700, blue: 120, purple: 100, olive: 70, gold: 10 });
    expect(spawn(.5).gimmicks[0]).toHaveProperty('variant', 'red');
  });
  it('retains its variant while scared and running, without further random draws', () => {
    const st = spawn(.75), g = st.gimmicks[0]!;
    g.x = 100; g.scare = 90;
    for (let i = 0; i < 60; i++) updateGimmicks(st, sequenceRng([]), env);
    expect(g).toHaveProperty('variant', 'blue');
    expect(g.x).toBeGreaterThan(300);
  });
  it('leaves the party crab fields and red paint unchanged', () => {
    const g = spawn(.999, 'partyCrab').gimmicks[0]!;
    expect(g).not.toHaveProperty('variant');
    const fills: string[] = [], strokes: string[] = [];
    const { ctx } = recordingCanvas({ keepState: false,
      onSet: (key, value) => { if (key === 'fillStyle') fills.push(value as string); if (key === 'strokeStyle') strokes.push(value as string); },
    });
    if (g.type !== 'partyCrab') throw new Error('expected party crab');
    drawCrab(ctx, g);
    expect(fills.filter(c => c === '#e74c3c')).toHaveLength(3);
    expect(strokes[0]).toBe('#c0392b');
    expect(fills).toContain('#b282ce');
  });
});
