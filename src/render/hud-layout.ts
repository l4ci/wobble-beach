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

/** Unbekannt oder mobil: unveränderte Maße. */
export function hudMetrics(compactDesktop: boolean | undefined): HudMetrics { return compactDesktop ? COMPACT : FULL; }

/** Geräte-Fakten für die Desktop-Erkennung; fehlende Angaben zählen als „nicht Desktop“. */
export interface HudCapabilities {
  width: number; height: number; finePointer: boolean; hover: boolean; anyCoarsePointer: boolean; maxTouchPoints: number;
}
/** Desktop nur bei großem Fenster und reiner Maus-Eingabe: Touch-Laptops, Tablets und Handys mit Maus behalten die volle Größe. */
export function isCompactDesktop(c: Partial<HudCapabilities>): boolean {
  return (c.width ?? 0) >= 1024 && (c.height ?? 0) >= 600 && c.finePointer === true && c.hover === true && c.anyCoarsePointer === false && c.maxTouchPoints === 0;
}
