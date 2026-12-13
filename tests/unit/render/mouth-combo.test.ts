import { beforeAll, describe, expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { drawFace } from '../../../src/render/skins/face';
import { loadAllSkinParts, PARTS } from '../../../src/render/skins/registry';
import type { MouthCombo, PartFrame } from '../../../src/render/skins/types';
import type { FaceKind } from '../../../src/game/faces';

/** #2253: mouth parts declare how they combine with the expression mouth; face.ts names no part id. */
const DECLARED: Readonly<Record<string, MouthCombo>> = {
  icingsmile: 'hidden', lollipop: 'closed', pipe: 'closed', snorkel: 'closed', tongue: 'noTongue', fangs: 'noTeeth',
};

function record(kind: FaceKind, combo?: MouthCombo): string[] {
  const calls: string[] = [];
  const ctx = new Proxy({}, {
    get: (_t, op: string) => (...a: unknown[]) => { calls.push(`${op}(${a.map(v => typeof v === 'number' ? v.toFixed(3) : String(v)).join(',')})`); },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const f: PartFrame = { x: 0, y: 0, scale: 1, rot: 0, palette: PALETTES.Orange, gaze: 0, facing: 1 };
  drawFace(ctx, f, kind, 0, undefined, combo);
  return calls;
}

describe('mouth part combination', () => {
  beforeAll(() => loadAllSkinParts());

  it('each mouth part declares its combination in its own data', () => {
    for (const [id, combo] of Object.entries(DECLARED)) expect(PARTS[id]?.mouth, id).toBe(combo);
    for (const part of Object.values(PARTS)) if (part.anchor !== 'mouth') expect(part.mouth, part.id).toBeUndefined();
  });

  it('hidden drops the mouth in every expression', () => {
    for (const kind of ['neutral', 'jump', 'smash', 'lost', 'cheer'] as const) {
      expect(record(kind, 'hidden').length, kind).toBeLessThan(record(kind).length);
    }
  });

  it('closed draws the neutral mouth except when lost', () => {
    const neutral = record('neutral').slice(-5).join('|');
    for (const kind of ['jump', 'smash', 'cheer'] as const) expect(record(kind, 'closed').slice(-5).join('|'), kind).toBe(neutral);
    expect(record('lost', 'closed')).toEqual(record('lost'));
  });

  it('noTongue and noTeeth change only their expressions', () => {
    expect(record('cheer', 'noTongue')).not.toEqual(record('cheer'));
    expect(record('neutral', 'noTongue')).toEqual(record('neutral'));
    expect(record('smash', 'noTeeth')).not.toEqual(record('smash'));
    expect(record('jump', 'noTeeth')).not.toEqual(record('jump'));
    expect(record('neutral', 'noTeeth')).toEqual(record('neutral'));
  });
});
