import { describe, expect, it } from 'vitest';
import { BLOB_R_UP } from '../../../src/config/constants';
import { HEAD_SHAPES } from '../../../src/render/skins/head-shapes';

type Call = { op: 'moveTo' | 'lineTo' | 'arc' | 'quadraticCurveTo'; args: number[] };

/** Zeichnet die Pfadaufrufe mit und führt den aktuellen Endpunkt mit. */
function record(shape: keyof typeof HEAD_SHAPES, ux = 3, uy = -70, r = BLOB_R_UP) {
  const calls: Call[] = [];
  const ctx = new Proxy({}, {
    get: (_t, op: string) => (...args: number[]) => { calls.push({ op: op as Call['op'], args }); },
  }) as unknown as CanvasRenderingContext2D;
  HEAD_SHAPES[shape].arc(ctx, ux, uy, r);
  const endOf = (c: Call): [number, number] => c.op === 'arc'
    ? [c.args[0] + Math.cos(c.args[4]) * c.args[2], c.args[1] + Math.sin(c.args[4]) * c.args[2]]
    : [c.args[c.args.length - 2], c.args[c.args.length - 1]];
  return { calls, end: endOf(calls[calls.length - 1]), endOf };
}

describe('HEAD_SHAPES.bumps', () => {
  const { calls, end, endOf } = record('bumps');

  it('setzt den Pfad ohne moveTo fort', () => {
    expect(calls.some((c) => c.op === 'moveTo')).toBe(false);
  });

  it('läuft mit nie fallenden Bogenwinkeln von links nach rechts', () => {
    const arcs = calls.filter((c) => c.op === 'arc');
    expect(arcs.length).toBe(3);
    let last = -Infinity;
    for (const a of arcs) {
      expect(a.args[3]).toBeGreaterThanOrEqual(last);
      expect(a.args[4]).toBeGreaterThanOrEqual(a.args[3]);
      last = a.args[4];
    }
  });

  it('ist stetig: jeder Bogen beginnt am Endpunkt der vorigen Noppe', () => {
    for (let i = 1; i < calls.length; i++) {
      const c = calls[i];
      if (c.op !== 'arc') continue;
      const [px, py] = endOf(calls[i - 1]);
      expect(c.args[0] + Math.cos(c.args[3]) * c.args[2]).toBeCloseTo(px, 9);
      expect(c.args[1] + Math.sin(c.args[3]) * c.args[2]).toBeCloseTo(py, 9);
    }
  });

  it('endet am selben Punkt wie plain', () => {
    const plain = record('plain').end;
    expect(Math.abs(end[0] - plain[0])).toBeLessThan(1e-9);
    expect(Math.abs(end[1] - plain[1])).toBeLessThan(1e-9);
  });
});
