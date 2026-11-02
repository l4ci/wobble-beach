import type { Anchor } from './types';

/** Achsenparallele Box in Anker-Koordinaten (px bei scale 1, rot 0; Ursprung = Ankerpunkt). */
export interface Box { x0: number; y0: number; x1: number; y1: number }

/**
 * Slot-Rahmen je Anker: Raum, in dem ein Teil zeichnen darf (Anker-px bei scale 1, beide Blickrichtungen).
 * Zeilen sind die Hüllen der vorhandenen Teile plus 1–2 px Luft; eine Erweiterung ist eine Designentscheidung,
 * kein Weg, ein zu großes Teil durchzuwinken.
 */
export const SLOT_FRAMES: Record<Anchor, Box> = {
  hair: { x0: -34, y0: -12, x1: 34, y1: 38 },
  'head-top': { x0: -48, y0: -42, x1: 48, y1: 18 },
  'eye-line': { x0: -24, y0: -10, x1: 24, y1: 8 },
  mouth: { x0: -18, y0: -8, x1: 18, y1: 14 },
  // Körpermitte bei y −42: der Rahmen reicht bis zum Fußpunkt (lokal y 42) plus Konturluft.
  body: { x0: -42, y0: -16, x1: 42, y1: 44 },
  neck: { x0: -30, y0: -6, x1: 30, y1: 14 },
};

/** Verständliche Meldungen, wenn `drawn` den Rahmen verlässt; leer = passt. `drawn === null`: Teil zeichnet nichts. */
export function fitViolations(drawn: Box | null, frame: Box, tol = 1): string[] {
  if (!drawn) return ['Teil zeichnet nichts (leere Fläche am Anker)'];
  const out: string[] = [];
  const over = (side: string, px: number) => { if (px > tol) out.push(`ragt ${Math.round(px * 10) / 10} px über den Slot-Rahmen nach ${side}`); };
  over('links', frame.x0 - drawn.x0); over('rechts', drawn.x1 - frame.x1);
  over('oben', frame.y0 - drawn.y0); over('unten', drawn.y1 - frame.y1);
  return out;
}
