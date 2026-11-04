import type { Side } from '../sim/types';

/** Local HUD geometry. Grow only markers on narrow screens, preserving the score/name sizing. */
export function setDiamondLayout(count: number, cssScale: number): { radius: number; pitch: number; y: number; width: number } {
  const size = Math.max(16, 16 / cssScale);
  return { radius: size / 2, pitch: size * 23 / 16, y: -size / 2 - 8 / cssScale, width: Math.max(0, count - 1) * size * 23 / 16 + size };
}

/** Canonical 1/2 glyphs and matching name badges make equal player colors unambiguous. */
export function drawSetDiamonds(ctx: CanvasRenderingContext2D, slots: readonly (Side | null)[], colors: readonly [string, string], cssScale: number): void {
  const { radius, pitch, y } = setDiamondLayout(slots.length, cssScale);
  ctx.save();
  ctx.lineJoin = 'round'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `900 ${radius * 1.25}px system-ui, sans-serif`;
  for (let i = 0; i < slots.length; i++) {
    const x = (i - (slots.length - 1) / 2) * pitch, winner = slots[i];
    ctx.beginPath(); ctx.moveTo(x, y - radius); ctx.lineTo(x + radius, y); ctx.lineTo(x, y + radius); ctx.lineTo(x - radius, y); ctx.closePath();
    if (winner !== null) { ctx.fillStyle = colors[winner]; ctx.fill(); }
    ctx.lineWidth = 2 / cssScale; ctx.strokeStyle = '#172e38'; ctx.stroke();
    // Unplayed sets remain empty; only confirmed winners carry a participant glyph.
    if (winner !== null) {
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
