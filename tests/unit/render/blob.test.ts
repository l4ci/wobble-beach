import { beforeAll, describe, expect, it } from 'vitest';
import { paletteFor } from '../../../src/data/colors';
import { drawBlob } from '../../../src/render/blob';
import { DEFAULT_SKIN_REF, resolveSkin } from '../../../src/render/skins/registry';
import type { Anchor, SkinPart } from '../../../src/render/skins/types';
import type { BlobState } from '../../../src/sim/types';

beforeAll(() => {
  if (typeof globalThis.Path2D === 'undefined') {
    (globalThis as { Path2D?: unknown }).Path2D = class { ellipse() {} };
  }
});

interface Frame { scaled: boolean }

/** Zeichnet Aufrufe mit; führt Save-Stack und Skalierung je Frame mit. */
function record() {
  const stack: Frame[] = [{ scaled: false }];
  const strokes: { lineWidth: number; scaled: boolean }[] = [];
  const props: Record<string, unknown> = { lineWidth: 1 };
  const saved: Record<string, unknown>[] = [];
  let minDepth = 0;
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get(_t, op: string) {
      if (op in props) return props[op];
      return (...args: number[]) => {
        switch (op) {
          case 'save': stack.push({ scaled: stack[stack.length - 1].scaled }); saved.push({ ...props }); break;
          case 'restore': stack.pop(); Object.assign(props, saved.pop()); minDepth = Math.min(minDepth, stack.length - 1); break;
          case 'scale': if (args[0] !== 1 || args[1] !== 1) stack[stack.length - 1].scaled = true; break;
          case 'stroke': strokes.push({ lineWidth: props.lineWidth as number, scaled: stack[stack.length - 1].scaled }); break;
          case 'createRadialGradient': case 'createLinearGradient': return gradient;
          case 'measureText': return { width: 10 };
        }
        return undefined;
      };
    },
    set(_t, prop: string, v) { props[prop] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, strokes, depth: () => stack.length - 1, minDepth: () => minDepth };
}

describe('drawBlob', () => {
  it('zieht die Kontur mit konstanter Breite ohne aktive Verformungs-Skalierung', () => {
    const b = {
      x: 300, y: 400, vx: 0, vy: 0, onGround: true, cd: 0, color: '#e8a', light: '#fcd', name: 'x',
      wobV: 0, swayV: 0,
      cos: { wob: 0.3, sway: 12, wobT: 0, shrinkT: 100, landT: 0, atWall: false },
    } as BlobState;
    const ball = { x: 400, y: 200, vx: 0, vy: 0, ang: 0, lastHitBy: 0, grounded: false };
    const r = record();
    drawBlob(r.ctx, b, 0, {
      shadow: { sx: 1, sy: 1 }, frame: 0, phase: 'play', ball, look: { x: 0, y: 0 },
      palette: paletteFor('#e8a'), skin: resolveSkin(DEFAULT_SKIN_REF), face: 'neutral',
    });
    expect(r.strokes.length).toBeGreaterThan(0);
    expect(r.strokes[0]).toEqual({ lineWidth: 2.6, scaled: false });
    expect(r.depth()).toBe(0);
    expect(r.minDepth()).toBe(0);
  });

  it('Zeichenreihenfolge der Slots: Haar < Kopf < Körper < Hals < Mund < Augenlinie', () => {
    const b = {
      x: 300, y: 400, vx: 0, vy: 0, onGround: true, cd: 0, color: '#e8a', light: '#fcd', name: 'x',
      wobV: 0, swayV: 0,
      cos: { wob: 0, sway: 0, wobT: 0, shrinkT: 0, landT: 0, atWall: false },
    } as BlobState;
    const ball = { x: 400, y: 200, vx: 0, vy: 0, ang: 0, lastHitBy: 0, grounded: false };
    const order: string[] = [];
    const mk = (id: string, anchor: Anchor): SkinPart => ({ id, anchor, swatch: '#000000', draw: () => { order.push(id); } });
    const base = resolveSkin(DEFAULT_SKIN_REF);
    // Absichtlich in umgekehrter Reihenfolge der Slots, damit nur PART_ORDER sortiert
    const skin = { ...base, parts: [mk('brille', 'eye-line'), mk('bart', 'mouth'), mk('kette', 'neck'), mk('gürtel', 'body'), mk('hut', 'head-top'), mk('haar', 'hair')] };
    drawBlob(record().ctx, b, 0, {
      shadow: null, frame: 0, phase: 'play', ball, look: { x: 0, y: 0 },
      palette: paletteFor('#e8a'), skin, face: 'neutral',
    });
    expect(order).toEqual(['haar', 'hut', 'gürtel', 'kette', 'bart', 'brille']);
  });
});
