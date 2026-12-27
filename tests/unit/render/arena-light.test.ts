import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Arena } from '../../../src/config/arenas';
import type { Daytime } from '../../../src/config/sky';
import { createIllustration } from '../../../src/render/arenas/illustration';
import { recordingCanvas, type Call } from '../fx/recording-canvas';

const FX = { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: false, fps: false, screenShake: true };
const PANE = [-53.28, -30, 106.56, 20];   // the lit strip on the lowest floor of a pagoda, in its own units

let layers: Call[][] = [];
beforeEach(() => {
  layers = [];
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} });
  vi.stubGlobal('document', { createElement: () => { const c = recordingCanvas({ width: 1000, height: 600 }); layers.push(c.raw); return c.canvas; } });
});
afterEach(() => vi.unstubAllGlobals());

/** Every call and state write of the cached scenery. */
function scenery(arena: Arena, daytime: Daytime): Call[] {
  createIllustration(recordingCanvas({ width: 1000, height: 600 }).ctx, arena, daytime, FX);
  return layers[0]!;
}
const fills = (calls: Call[]): string[] => [...new Set(calls.filter(c => c[0] === 'fillStyle' && typeof c[1] === 'string').map(c => c[1] as string))];
/** Leaf green: green is clearly the strongest channel (a pale glint on the water is not). Night plants are blue-green, with blue on top. */
const leafGreen = (hex: string): boolean => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  return g > r + 10 && g > b + 10;
};
/** The colour set last before the fillRect with these arguments. */
function fillOfRect(calls: Call[], args: number[]): unknown {
  const at = calls.findIndex(c => c[0] === 'fillRect' && args.every((v, i) => Math.abs((c[i + 1] as number) - v) < 0.01));
  expect(at).toBeGreaterThan(0);
  return calls.slice(0, at).filter(c => c[0] === 'fillStyle').at(-1)![1];
}

describe('light of the arena scenery', () => {
  it.each(['night', 'deepnight'] as const)('2803 paints no daytime green on the plants of the cove and the jungle at %s', daytime => {
    for (const arena of ['cove', 'jungle'] as const) {
      expect(fills(scenery(arena, 'noon')).filter(leafGreen).length, `${arena} noon`).toBeGreaterThan(5);
      layers = [];
      expect(fills(scenery(arena, daytime)).filter(leafGreen), `${arena} ${daytime}`).toEqual([]);
      layers = [];
    }
  });

  it.each(['night', 'deepnight'] as const)('2803 lays no flat veil over the moon of the jungle at %s', daytime => {
    const calls = scenery('jungle', daytime);
    let fill: unknown;
    const veils: unknown[] = [];
    for (const [op, ...args] of calls) {
      if (op === 'fillStyle') fill = args[0];
      if (op === 'fillRect' && args.join() === '0,0,1000,600' && typeof fill === 'string') veils.push(fill);
    }
    expect(veils).toEqual([]);
  });

  it('2803 lights the pagoda windows only when the sun is low or down', () => {
    const at = (daytime: Daytime) => { layers = []; return fillOfRect(scenery('lake', daytime), PANE); };
    const night = at('night');
    for (const daytime of ['dusk', 'deepnight', 'dawn'] as const) expect(at(daytime), daytime).toBe(night);
    const noon = at('noon');
    expect(noon).not.toBe(night);
    expect(at('afternoon')).toBe(noon);
  });

  it('2803 puts out the roof lamps of the pagodas and their streaks on the water by day', () => {
    const LAMP = '#ff8042', STREAK = '#ffc980a1';
    const used = (daytime: Daytime) => { layers = []; return fills(scenery('lake', daytime)).filter(c => c === LAMP || c === STREAK).sort(); };
    for (const daytime of ['dusk', 'night', 'deepnight', 'dawn'] as const) expect(used(daytime), daytime).toEqual([LAMP, STREAK]);
    for (const daytime of ['noon', 'afternoon'] as const) expect(used(daytime), daytime).toEqual([]);
  });

  it.each(['noon', 'dusk', 'night'] as const)('2942 keeps the stadium crowd in close tones at %s, so that the ball leads', daytime => {
    const tones: number[] = [];
    let dot: Call | undefined;
    for (const call of scenery('stadium', daytime)) {
      if (call[0] === 'ellipse') dot = call;
      if (call[0] !== 'fillStyle' || !dot || typeof call[1] !== 'string') continue;
      const [, , y, r] = dot as [string, number, number, number], hex = call[1];
      if (y > 235 && y < 440 && r >= 2 && r <= 5.2) tones.push([1, 3, 5].reduce((sum, i, n) => sum + parseInt(hex.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][n]!, 0));
      dot = undefined;
    }
    expect(tones.length, 'a full stadium').toBeGreaterThan(1400);
    expect(Math.max(...tones) - Math.min(...tones)).toBeLessThan(50);
  });
});
