import { describe, expect, it } from 'vitest';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import { recordingCanvas } from '../fx/recording-canvas';
import { drawPart, partFrame } from './part-calls';

/** World box of a part's path points at rest, relative to its anchor; +x = facing side. */
function box(id: string, idx: 0 | 1) {
  const f = partFrame(id, idx), { pts } = drawPart(id, f);
  const xs = pts.map(([x]) => (x - f.x) * f.facing), ys = pts.map(([, y]) => y - f.y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

describe.each([0, 1] as const)('shapes that name the item on side %i (#2806)', (idx) => {
  it('hangs the necktie down to the belly', () => {
    // Neck at y −52; the darker belly starts near −38.
    expect(box('necktie', idx).bottom).toBeGreaterThan(24);
  });
  it('loops the stethoscope from one body side to the other in one path, with the disc below it', () => {
    const f = partFrame('stethoscope', idx), first = drawPart('stethoscope', f).log.join('\n').split('beginPath()')[1];
    expect(first.match(/moveTo/g), 'one unbroken tube').toHaveLength(1);
    const b = box('stethoscope', idx);
    expect(b.left, 'reaches the back side').toBeLessThan(-20);
    expect(b.right, 'reaches the front side').toBeGreaterThan(20);
    expect(b.bottom).toBeGreaterThan(14);
  });
  it('gives the fangs a length that shows below the mouth', () => {
    const b = box('fangs', idx);
    expect(b.bottom - b.top).toBeGreaterThan(6);
  });
  it('curves the visor brim down in front of the head', () => {
    const b = box('visor', idx);
    expect(b.right).toBeGreaterThan(36);
    expect(b.bottom - b.top).toBeGreaterThan(16);
  });
});

it('draws the Earth ball from smooth continents without the hard white oval (#2808)', () => {
  const fills: string[] = [], calls: string[] = [];
  const { ctx } = recordingCanvas({ keepState: false,
    handlers: { createRadialGradient: () => ({ addColorStop: () => {} }) },
    onCall: (op) => { calls.push(op); }, onSet: (prop, v) => { if (prop === 'fillStyle') fills.push(String(v)); } });
  BALL_STYLES['ball:earth'].draw(ctx, 28);
  expect(fills).not.toContain('rgba(255,255,255,.75)');
  expect(calls.filter((op) => op === 'quadraticCurveTo').length, 'curved coastlines').toBeGreaterThan(40);
});
