import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Warmes Goldbraun der Grundfarbe statt `HAIR_BASE` (Vorgabe #1273); Varianten bringen ihre Haarfarbe über `tint`. */
export const LIONMANE_BASE = { fill: '#b9782a', edge: '#5e3a10' } as const;
const FILL = LIONMANE_BASE.fill, EDGE = LIONMANE_BASE.edge;

/** Mähnenscheibe hinter dem Kopf (eigene Teil-Hülle in `fit.ts`): Mitte, Radien der Büschelspitzen, Anteil der Büschelwurzeln, Zahl der Büschel. */
const CX = 0, CY = 14, RX = 39, RY = 28.5, ROOT = 0.8, TUFTS = 18;

/** Superellipse statt Ellipse: die Mähne bleibt bis unter die Wangen breit, wo der Körper sie sonst verdeckt. */
const se = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.62;
const pt = (a: number, k: number): [number, number] => [CX + RX * k * se(Math.cos(a)), CY + RY * k * se(Math.sin(a))];

/**
 * Große Löwenmähne: eine runde, zottige Scheibe hinter dem Kopf rahmt ihn ringsum über Scheitel und Seiten bis unter
 * die Wangen; die Büschelspitzen schwingen leicht nach hinten (−x). Vorne liegt ein zottiger Pony auf dem Scheitel,
 * der über der Stirn endet. Die Scheibe liegt hinter Körper und Gesicht, die Augen bleiben frei; beide Teile folgen
 * über `beginHat` der Blickrichtung (`facing`) und dem gestreckten Kopf.
 */
export const lionmane: SkinPart = {
  id: 'lionmane',
  anchor: 'hair', swatch: LIONMANE_BASE.fill,
  drawBehind(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    const step = (Math.PI * 2) / TUFTS;
    ctx.beginPath(); ctx.moveTo(...pt(0, ROOT));
    for (let i = 0; i < TUFTS; i++) {
      const a = step * i;
      ctx.quadraticCurveTo(...pt(a + step * 0.15, 1.04), ...pt(a - step * 0.3 + step, 1)); // Büschel nach außen, Spitze nach hinten
      ctx.quadraticCurveTo(...pt(a + step * 0.85, 0.9), ...pt(a + step, ROOT));
    }
    ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.2;                       // Zotteln: Striche von innen nach außen
    ctx.beginPath();
    for (let i = 0; i < TUFTS; i++) {
      const a = step * (i + 0.5);
      ctx.moveTo(...pt(a, 0.8)); ctx.lineTo(...pt(a - step * 0.12, 0.93));
    }
    ctx.stroke();
    ctx.restore();
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    // Pony: folgt dem Scheitel, Unterkante in Zotteln über der Stirn
    ctx.beginPath(); ctx.moveTo(-21, 14);
    ctx.quadraticCurveTo(-25, -9, 0, -9); ctx.quadraticCurveTo(21, -9, 20, 9);
    ctx.quadraticCurveTo(18, 7, 16, 11); ctx.quadraticCurveTo(13, 5, 9, 9);
    ctx.quadraticCurveTo(6, 3, 2, 8); ctx.quadraticCurveTo(-2, 3, -6, 9);
    ctx.quadraticCurveTo(-9, 5, -13, 12); ctx.quadraticCurveTo(-16, 7, -21, 14);
    ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const [x, y] of [[-14, 0], [-6, -3], [3, -3], [11, 0]] as const) { ctx.moveTo(x, y); ctx.lineTo(x - 1.5, y + 4); }
    ctx.stroke();
    ctx.restore();
  },
};
