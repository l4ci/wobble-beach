/** Maße für die Beschriftungs-Einpassung (`drawFittedLabel`). */
export interface LabelMetrics { start: number; min: number; wrapStart: number; wrapMin: number; lineH: number }
/** Größen des Spielstand-/Namensblocks im HUD. */
export interface HudMetrics {
  scoreSize: number; /** Mitte der Punkt-Pulsierung (y) */ pulseY: number; nameY: number; nameMaxW: number;
  /** nominelle Höhe einer einzeiligen Beschriftung */ lineH: number; label: LabelMetrics; reasonGap: number;
}

const FULL: HudMetrics = {
  scoreSize: 50, pulseY: 24, nameY: 54, nameMaxW: 104, lineH: 17,
  label: { start: 17, min: 12, wrapStart: 15, wrapMin: 10, lineH: 17 }, reasonGap: 9,
};
/** Desktop-only: Score und Namen etwa 12 % kleiner (#280); Spalten und Anker bleiben. */
const COMPACT: HudMetrics = {
  scoreSize: 44, pulseY: 21, nameY: 48, nameMaxW: 104, lineH: 15,
  label: { start: 15, min: 11, wrapStart: 14, wrapMin: 10, lineH: 15 }, reasonGap: 9,
};

/** Nur Handys (#579): Score etwa 15 % kleiner, Namen etwa 20 % größer; Anker rücken mit, Spalten bleiben. */
const PHONE: HudMetrics = {
  scoreSize: 42, pulseY: 20, nameY: 46, nameMaxW: 104, lineH: 20,
  label: { start: 20, min: 14, wrapStart: 18, wrapMin: 12, lineH: 20 }, reasonGap: 9,
};

/** Größenklasse des HUD: `full` (Legacy, Tablets, Touch-Laptops, unbekannt), `compact` (Desktop, #280), `phone` (#579). */
export type HudSize = 'compact' | 'phone' | 'full';
export function hudMetrics(size: HudSize | undefined): HudMetrics { return size === 'compact' ? COMPACT : size === 'phone' ? PHONE : FULL; }

/** Geräte-Fakten für die Desktop-Erkennung; fehlende Angaben zählen als „nicht Desktop“. */
export interface HudCapabilities {
  width: number; height: number; finePointer: boolean; hover: boolean; anyCoarsePointer: boolean; maxTouchPoints: number;
}
/** Desktop nur bei großem Fenster und reiner Maus-Eingabe: Touch-Laptops, Tablets und Handys mit Maus behalten die volle Größe. */
export function isCompactDesktop(c: Partial<HudCapabilities>): boolean {
  return (c.width ?? 0) >= 1024 && (c.height ?? 0) >= 600 && c.finePointer === true && c.hover === true && c.anyCoarsePointer === false && c.maxTouchPoints === 0;
}
/** Handy: Touch und kurze Fensterseite unter 600 px (Hoch- und Querformat); Tablets ab 600 px, Maus-Fenster und Unbekanntes nicht. */
export function isPhone(c: Partial<HudCapabilities>): boolean {
  if (c.width === undefined || c.height === undefined) return false;
  return Math.min(c.width, c.height) < 600 && (c.anyCoarsePointer === true || (c.maxTouchPoints ?? 0) > 0);
}
export function hudSize(c: Partial<HudCapabilities>): HudSize { return isCompactDesktop(c) ? 'compact' : isPhone(c) ? 'phone' : 'full'; }
