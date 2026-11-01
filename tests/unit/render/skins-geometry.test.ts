import { describe, expect, it } from 'vitest';
import { BLOB_R_UP, BLOB_UP_Y } from '../../../src/config/constants';
import { PALETTES } from '../../../src/data/colors';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { cap } from '../../../src/render/skins/parts/cap';
import { headband } from '../../../src/render/skins/parts/headband';
import { sunglasses } from '../../../src/render/skins/parts/sunglasses';
import type { PartFrame } from '../../../src/render/skins/types';

const neutral = { wob: 0, wobT: 0, sway: 0, shrinkT: 0 };

describe('blobGeometry', () => {
  it('liefert im Neutralfall die Ruheform', () => {
    const g = blobGeometry(neutral, 0, 0);
    expect(g.sx).toBeCloseTo(1, 9);
    expect(g.sy).toBeCloseTo(1, 9);
    expect(g.ux).toBeCloseTo(0, 9);
    expect(g.uy).toBeCloseTo(-BLOB_UP_Y, 9);
    expect(g.mx).toBeCloseTo(0, 9);
    expect(g.shr).toBe(1);
  });
});

describe('anchorFrames', () => {
  const pal = PALETTES.Orange;
  const b = { wob: 0.3, wobT: 0, sway: 12, shrinkT: 100 };
  const g = blobGeometry(b, 0, 0);
  const f = anchorFrames(g, 100, 400, 0, pal, 0.5);

  it('head-top liegt BLOB_R_UP·sy·shr über dem transformierten Kopfmittelpunkt', () => {
    const cx = 100 + g.ux * g.sx * g.shr, cy = 400 + g.uy * g.sy * g.shr;
    expect(Math.hypot(f['head-top'].x - cx, f['head-top'].y - cy)).toBeCloseTo(BLOB_R_UP * g.sy * g.shr, 6);
  });

  it('scale = √(sx·sy)·shr', () => {
    expect(f.waist.scale).toBe(Math.sqrt(g.sx * g.sy) * g.shr);
  });

  it('rot ist 0 ohne sway, positiv mit sway', () => {
    expect(anchorFrames(blobGeometry(neutral, 0, 0), 0, 0, 0, pal, 0)['head-top'].rot).toBe(0);
    expect(f['head-top'].rot).toBeGreaterThan(0);
  });

  it('eye-line spiegelt sich je Spieler und reicht Palette/Gaze durch', () => {
    const g0 = blobGeometry(neutral, 0, 0);
    const a = anchorFrames(g0, 0, 0, 0, pal, 0.2)['eye-line'], c = anchorFrames(g0, 0, 0, 1, pal, 0.2)['eye-line'];
    expect(a.x).toBeCloseTo(9, 9);
    expect(c.x).toBeCloseTo(-9, 9);
    expect(a.palette).toBe(pal);
    expect(a.gaze).toBe(0.2);
  });
});

describe('facing', () => {
  const pal = PALETTES.Orange;
  const g0 = blobGeometry(neutral, 0, 0);

  it('Seite 0 schaut nach +x, Seite 1 nach −x, für alle Anker', () => {
    for (const a of Object.values(anchorFrames(g0, 0, 0, 0, pal, 0))) expect(a.facing).toBe(1);
    for (const a of Object.values(anchorFrames(g0, 0, 0, 1, pal, 0))) expect(a.facing).toBe(-1);
  });

  /** Zeichnet Aufrufe samt aktueller x-Skalierung mit. */
  function record(draw: (ctx: CanvasRenderingContext2D, f: PartFrame) => void, facing: 1 | -1) {
    const calls: string[] = [];
    let sx = 1; const stack: number[] = [];
    const ctx = new Proxy({}, {
      get: (_t, op: string) => (...args: number[]) => {
        if (op === 'save') stack.push(sx);
        if (op === 'restore') sx = stack.pop() ?? 1;
        if (op === 'scale') sx *= args[0];
        calls.push(`${op}(${args.join(',')})`);
      },
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    draw(ctx, { x: 0, y: 0, scale: 1, rot: 0, palette: pal, gaze: 0, facing });
    return calls;
  }

  it('cap: Schirm wird für facing −1 nach −x gespiegelt', () => {
    expect(record(cap.draw, -1)).not.toEqual(record(cap.draw, 1));
    expect(record(cap.draw, 1).some((c) => c.startsWith('scale(-1'))).toBe(false);
    expect(record(cap.draw, -1).some((c) => c.startsWith('scale(-1'))).toBe(true);
  });

  /** x-Werte aller moveTo/lineTo-Punkte nach der x-Skalierung (gerätenah). */
  function lineXs(draw: (ctx: CanvasRenderingContext2D, f: PartFrame) => void, facing: 1 | -1): number[] {
    const xs: number[] = [];
    let sx = 1; const stack: number[] = [];
    const ctx = new Proxy({}, {
      get: (_t, op: string) => (...args: number[]) => {
        if (op === 'save') stack.push(sx);
        if (op === 'restore') sx = stack.pop() ?? 1;
        if (op === 'scale') sx *= args[0];
        if (op === 'moveTo' || op === 'lineTo') xs.push(args[0] * sx);
      },
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    draw(ctx, { x: 0, y: 0, scale: 1, rot: 0, palette: pal, gaze: 0, facing });
    return xs;
  }

  it('headband: Knoten (äußerster Punkt) sitzt hinten, also −x auf Seite 0 und +x auf Seite 1', () => {
    const extreme = (xs: number[]) => xs.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
    expect(extreme(lineXs(headband.draw, 1))).toBeLessThan(0);
    expect(extreme(lineXs(headband.draw, -1))).toBeGreaterThan(0);
  });

  it('sunglasses: Bügel zeigt nach hinten, also −x auf Seite 0 und +x auf Seite 1', () => {
    const temple = (xs: number[]) => xs.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
    expect(temple(lineXs(sunglasses.draw, 1))).toBeLessThan(0);
    expect(temple(lineXs(sunglasses.draw, -1))).toBeGreaterThan(0);
  });
});
