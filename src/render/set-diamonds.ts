import type { Side } from '../sim/types';

/** Local HUD geometry. Grow only markers on narrow screens, preserving the score/name sizing. */
export function setDiamondLayout(count: number, cssScale: number, headroomCss = Infinity): { radius: number; pitch: number; y: number; width: number } {
  // Reserve a 12 CSS px score gap and 2 px at the top, including the outline.
  const available = Math.max(12, headroomCss - 12 - 2) / cssScale;
  const size = Math.min(Math.max(16, 16 / cssScale), available);
  return { radius: size / 2, pitch: size * 23 / 16, y: -size / 2 - 12 / cssScale, width: Math.max(0, count - 1) * size * 23 / 16 + size };
}

/** Digits (and the matching name badges) only disambiguate when both players share a color; otherwise the winner's fill is enough. */
export function drawSetDiamonds(ctx: CanvasRenderingContext2D, slots: readonly (Side | null)[], colors: readonly [string, string], cssScale: number, headroomCss = Infinity, showDigits = true): void {
  const { radius, pitch, y } = setDiamondLayout(slots.length, cssScale, headroomCss);
  ctx.save();
  ctx.lineJoin = 'round'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `900 ${radius * 1.25}px system-ui, sans-serif`;
  for (let i = 0; i < slots.length; i++) {
    const x = (i - (slots.length - 1) / 2) * pitch, winner = slots[i];
    ctx.beginPath(); ctx.moveTo(x, y - radius); ctx.lineTo(x + radius, y); ctx.lineTo(x, y + radius); ctx.lineTo(x - radius, y); ctx.closePath();
    if (winner !== null) { ctx.fillStyle = colors[winner]; ctx.fill(); }
    ctx.lineWidth = 2 / cssScale; ctx.strokeStyle = winner === null ? '#fff' : '#172e38'; ctx.stroke();
    // Unplayed sets remain empty; only confirmed winners carry a participant glyph.
    if (winner !== null && showDigits) {
      ctx.lineWidth = 2 / cssScale; ctx.strokeStyle = '#172e38'; ctx.fillStyle = '#fff';
      ctx.strokeText(String(winner + 1), x, y); ctx.fillText(String(winner + 1), x, y);
    }
  }
  ctx.restore();
}

export function drawParticipantBadge(ctx: CanvasRenderingContext2D, side: number, x: number, y: number): void {
  ctx.save(); ctx.font = '900 14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.lineWidth = 3; ctx.strokeStyle = '#172e38'; ctx.fillStyle = '#fff';
  ctx.strokeText(String(side + 1), x, y); ctx.fillText(String(side + 1), x, y);
  ctx.restore();
}
