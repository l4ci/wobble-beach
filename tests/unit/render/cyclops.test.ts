import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { drawFace } from '../../../src/render/skins/face';
import { eyesForItem } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';
import type { FaceKind } from '../../../src/game/faces';

const KINDS: FaceKind[] = ['neutral', 'jump', 'smash', 'lost', 'cheer'];

function record(id: string, kind: FaceKind, gaze = 0, facing: 1 | -1 = 1): string[] {
  const calls: string[] = [];
  const ctx = new Proxy({}, {
    get: (_t, op: string) => (...a: unknown[]) => { calls.push(`${op}(${a.map(v => typeof v === 'number' ? v.toFixed(3) : String(v)).join(',')})`); },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const f: PartFrame = { x: 0, y: 0, scale: 1, rot: 0, palette: PALETTES.Orange, gaze, facing };
  drawFace(ctx, f, kind, 0, eyesForItem(id));
  return calls;
}

describe('Zyklopenauge', () => {
  it('is an eyes item with a base and four color variants', () => {
    for (const id of ['cyclops', 'cyclops:blau', 'cyclops:grün', 'cyclops:braun', 'cyclops:lila']) expect(eyesForItem(id), id).toBeDefined();
  });

  it('draws a single centered eye instead of two side eyes', () => {
    for (const kind of KINDS) {
      const translates = record('cyclops', kind).filter(c => c.startsWith('translate('));
      // Face anchor + one eye at x = 0; the default eyes shift to ±8 instead.
      expect(translates, kind).toEqual(['translate(0.000,0.000)', 'translate(0.000,0.000)']);
      expect(record('roundeyes', kind).filter(c => c.startsWith('translate(')).length, kind).toBe(3);
    }
  });

  it('each of the five expressions looks different', () => {
    const drawings = KINDS.map(k => record('cyclops', k).join('|'));
    expect(new Set(drawings).size).toBe(KINDS.length);
  });

  it('gaze direction moves the pupil', () => {
    expect(record('cyclops', 'neutral', 0).join('|')).not.toBe(record('cyclops', 'neutral', Math.PI / 2).join('|'));
    expect(record('cyclops', 'neutral', 0).join('|')).not.toBe(record('cyclops', 'neutral', Math.PI).join('|'));
  });

  it('mirrors the pixel outline via facing', () => {
    expect(record('cyclops', 'neutral', 0, -1)).toContain('scale(-1.000,1.000)');
    expect(record('cyclops', 'neutral', 0, 1)).not.toContain('scale(-1.000,1.000)');
  });
});
