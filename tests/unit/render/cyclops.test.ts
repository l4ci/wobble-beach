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
  it('ist ein Augen-Item mit Basis und vier Farbvarianten', () => {
    for (const id of ['cyclops', 'cyclops:blau', 'cyclops:grün', 'cyclops:braun', 'cyclops:lila']) expect(eyesForItem(id), id).toBeDefined();
  });

  it('zeichnet ein einzelnes, mittiges Auge statt zwei seitlicher Augen', () => {
    for (const kind of KINDS) {
      const translates = record('cyclops', kind).filter(c => c.startsWith('translate('));
      // Gesichtsanker + ein Auge bei x = 0; die Standardaugen verschieben dagegen auf ±8.
      expect(translates, kind).toEqual(['translate(0.000,0.000)', 'translate(0.000,0.000)']);
      expect(record('roundeyes', kind).filter(c => c.startsWith('translate(')).length, kind).toBe(3);
    }
  });

  it('jeder der fünf Ausdrücke sieht anders aus', () => {
    const drawings = KINDS.map(k => record('cyclops', k).join('|'));
    expect(new Set(drawings).size).toBe(KINDS.length);
  });

  it('Blickrichtung verschiebt die Pupille', () => {
    expect(record('cyclops', 'neutral', 0).join('|')).not.toBe(record('cyclops', 'neutral', Math.PI / 2).join('|'));
    expect(record('cyclops', 'neutral', 0).join('|')).not.toBe(record('cyclops', 'neutral', Math.PI).join('|'));
  });

  it('spiegelt die Rasterkontur über facing', () => {
    expect(record('cyclops', 'neutral', 0, -1)).toContain('scale(-1.000,1.000)');
    expect(record('cyclops', 'neutral', 0, 1)).not.toContain('scale(-1.000,1.000)');
  });
});
