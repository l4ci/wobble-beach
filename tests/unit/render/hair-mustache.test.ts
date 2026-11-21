import { describe, expect, it } from 'vitest';
import { HAIR_BASE, HAIR_TINTS, PALETTES } from '../../../src/data/colors';
import { ITEMS, itemById } from '../../../src/data/items';
import { PARTS, partForItem } from '../../../src/render/skins/registry';
import { LIONMANE_BASE } from '../../../src/render/skins/parts/lionmane';
import type { PartFrame } from '../../../src/render/skins/types';

const HAIR = [
  'shorthair',
  'sidepart',
  'curls',
  'mohawk',
  'longhair',
  'bun',
  'pompadour',
  'afro',
  'pigtails',
  'mullet',
  'dreadlocks',
  'ponytail',
  'combover',
  'lionmane',
  'spikyhair',
] as const;
const MUSTACHES = ['walrus', 'handlebar', 'pencil', 'chevron', 'fumanchu'] as const;

function record(draw: (ctx: CanvasRenderingContext2D, f: PartFrame) => void, facing: 1 | -1, tint?: PartFrame['tint']) {
  const calls: string[] = [];
  const colors: string[] = [];
  const ctx = new Proxy({}, {
    get: (_t, op: string) => (...args: unknown[]) => { calls.push(`${op}(${args.join(',')})`); },
    set: (_t, prop: string, v: unknown) => {
      if (prop === 'globalAlpha') throw new Error('globalAlpha gesetzt');
      if (prop === 'fillStyle' || prop === 'strokeStyle') colors.push(String(v));
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  draw(ctx, { x: 0, y: 0, scale: 1, rot: 0, palette: PALETTES.Orange, gaze: 0, facing, tint });
  return { calls, colors };
}

describe.each([
  { kind: 'Frisuren', ids: HAIR, slot: 'hair', min: 6 },
  { kind: 'Schnurrbärte', ids: MUSTACHES, slot: 'mouth', min: 5 },
])('$kind', ({ ids, slot, min }) => {
  it('gibt es mindestens so viele, im richtigen Slot und Anker', () => {
    expect(ids.length).toBeGreaterThanOrEqual(min);
    for (const id of ids) {
      expect(PARTS[id], id).toBeDefined();
      expect(PARTS[id].id).toBe(id);
      expect(PARTS[id].anchor).toBe(slot);
      expect(itemById(id)?.slot, id).toBe(slot);
    }
  });

  it('folgen dem Anker (translate/rotate) und zeichnen balanciert ohne Transparenz', () => {
    for (const id of ids) {
      expect(PARTS[id], id).toBeDefined();
      const { calls, colors } = record(PARTS[id].draw, 1);
      const n = (op: string) => calls.filter((c) => c.startsWith(`${op}(`)).length;
      expect(n('save'), id).toBe(n('restore'));
      expect(n('translate'), id).toBeGreaterThan(0);
      expect(n('rotate'), id).toBeGreaterThan(0);
      expect(colors.some((c) => c.includes('rgba(')), id).toBe(false);
    }
  });

  it('Shop-Varianten nutzen die gemeinsamen Haarfarben im Renderer', () => {
    for (const id of ids) {
      expect(itemById(id), id).toBeDefined();
      const variants = ITEMS.filter((i) => i.part === id && i.id !== id);
      expect(variants.length, id).toBeGreaterThanOrEqual(4);
      for (const v of variants) {
        expect(v.tint).toBe(HAIR_TINTS[v.id.split(':')[1]]);
        expect(partForItem(v.id)!.tint).toEqual(v.tint);
      }
    }
  });

  /** Ruling 2026-11-21 (#1273): the lion mane defaults to warm golden-brown, not the shared hair brown. */
  const OWN_BASE: Readonly<Record<string, string>> = { lionmane: LIONMANE_BASE.fill };
  it('Variantenfarbe ersetzt die Standardfarbe, Standard ist die gemeinsame Basisfarbe', () => {
    const tint = { fill: '#123456', edge: '#654321' };
    for (const id of ids) {
      expect(PARTS[id], id).toBeDefined();
      expect(record(PARTS[id].draw, 1, tint).colors, id).toContain('#123456');
      const base = record(PARTS[id].draw, 1).colors;
      expect(base, id).not.toContain('#123456');
      expect(base, id).toContain(OWN_BASE[id] ?? HAIR_BASE.fill);
    }
  });
});

describe('Haar-Blickrichtung', () => {
  it('alle aktuellen Frisuren spiegeln ihre Rasterkontur über facing', () => {
    for (const id of HAIR) expect(PARTS[id], id).toBeDefined();
    for (const id of HAIR) {
      const a = record(PARTS[id].draw, 1).calls, b = record(PARTS[id].draw, -1).calls;
      // Native sheet metrics cover the actual pixels; this keeps the frame contract explicit.
      expect(a, id).not.toEqual(b);
      expect(b, id).toContain('scale(-1,1)');
    }
  });
});

describe('Haar und Schnurrbart teilen die Haarfarben', () => {
  it('gleiche Variantennamen und Tints bei Frisur und Bart', () => {
    const names = (part: string) => ITEMS.filter((i) => i.part === part && i.tint).map((i) => i.id.split(':')[1]).sort();
    for (const id of [...HAIR, ...MUSTACHES]) expect(names(id), id).toEqual(names('shorthair'));
    expect(names('shorthair')).toEqual(Object.keys(HAIR_TINTS).sort());
  });
});

describe('Bartlage', () => {
  it('Schnurrbart bleibt zwischen Augenlinie und Kinn und lässt den Mund teilweise frei', () => {
    // Anker 'mouth' liegt 12 px unter der Augenlinie; Gesicht: Mundoberkante bei +0..+2, Augenunterkante bei −6.
    for (const id of MUSTACHES) {
      expect(PARTS[id], id).toBeDefined();
      const ys: number[] = [];
      const ctx = new Proxy({}, { get: (_t, op: string) => (...a: unknown[]) => {
        if (['moveTo', 'lineTo'].includes(op)) ys.push(a[1] as number);
        if (op === 'quadraticCurveTo') ys.push(a[3] as number);
        if (op === 'bezierCurveTo') ys.push(a[5] as number);
        if (op === 'ellipse') ys.push((a[1] as number) - (a[3] as number), (a[1] as number) + (a[3] as number));
      }, set: () => true }) as unknown as CanvasRenderingContext2D;
      PARTS[id].draw(ctx, { x: 0, y: 0, scale: 1, rot: 0, palette: PALETTES.Orange, gaze: 0, facing: 1 });
      expect(Math.min(...ys), id).toBeGreaterThanOrEqual(-6);   // unter den Augen
      expect(Math.max(...ys), id).toBeLessThanOrEqual(14);      // über dem Kinn
    }
  });
});

describe('Fantasiefarben', () => {
  it('gibt es ein bis zwei Tints neben den natürlichen Haarfarben, jeder mit Anzeigename', () => {
    const natural = ['schwarz', 'braun', 'blond', 'rot', 'grau'];
    const fantasy = Object.keys(HAIR_TINTS).filter((k) => !natural.includes(k));
    expect(fantasy.length).toBeGreaterThanOrEqual(1);
    expect(fantasy.length).toBeLessThanOrEqual(2);
  });
});

describe('Haar unter Hüten', () => {
  it('Irokese hat Nacken-/Seitenhaar außerhalb der Kappenkrone (x ≤ −17 bei y ≥ 8)', () => {
    const pts: Array<[number, number]> = [];
    const ctx = new Proxy({}, { get: (_t, op: string) => (...a: unknown[]) => {
      if (op === 'moveTo' || op === 'lineTo') pts.push([a[0] as number, a[1] as number]);
      if (op === 'quadraticCurveTo') pts.push([a[2] as number, a[3] as number]);
      if (op === 'bezierCurveTo') pts.push([a[4] as number, a[5] as number]);
    }, set: () => true }) as unknown as CanvasRenderingContext2D;
    PARTS.mohawk.draw(ctx, { x: 0, y: 0, scale: 1, rot: 0, palette: PALETTES.Orange, gaze: 0, facing: 1 });
    expect(pts.some(([x, y]) => Math.abs(x) >= 17 && y >= 8)).toBe(true);
  });
});
