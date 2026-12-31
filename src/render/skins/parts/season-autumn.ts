import { beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { line, polygon } from '../../drawing-primitives';
import { MAPLE_LEAF } from '../../maple-leaf';

const CUP = '#a8672e', CUP_EDGE = '#4a270c', SCALE = '#d39450';
/** The cup of an acorn as a cap: rows of scales, a thick rim and a short stem. */
export const acornhat: SkinPart = {
  id: 'acornhat', anchor: 'head-top', swatch: CUP,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    ctx.beginPath(); ctx.moveTo(1, -24); ctx.quadraticCurveTo(0, -33, 7, -38); ctx.strokeStyle = CUP_EDGE; ctx.lineWidth = 8.4; ctx.stroke(); ctx.strokeStyle = '#7b4a1f'; ctx.lineWidth = 5; ctx.stroke(); ctx.lineWidth = 1.8;
    const dome = (): void => { ctx.beginPath(); ctx.moveTo(-30, 9); ctx.bezierCurveTo(-34, -15, -17, -27, 0, -27); ctx.bezierCurveTo(17, -27, 34, -15, 30, 9); ctx.quadraticCurveTo(0, 1, -30, 9); ctx.closePath(); };
    dome(); ctx.fillStyle = CUP; ctx.fill();
    ctx.save(); dome(); ctx.clip();
    for (let r = 0; r < 5; r++) for (let k = -5; k <= 5; k++) {
      const x = k * 9 + (r % 2 ? 4.5 : 0), y = -25 + r * 7.4 + x * x * 0.006;
      ctx.beginPath(); ctx.moveTo(x - 4.5, y); ctx.quadraticCurveTo(x - 4, y + 6.4, x, y + 7.6); ctx.quadraticCurveTo(x + 4, y + 6.4, x + 4.5, y); ctx.closePath(); ctx.lineWidth = 1.1; fillStroke(ctx, (r + k) % 2 ? SCALE : '#bd7b3a', CUP_EDGE);
    }
    ctx.restore(); dome(); ctx.lineWidth = 1.8; ctx.strokeStyle = CUP_EDGE; ctx.stroke();
    // rim
    ctx.beginPath(); ctx.moveTo(-32, 7); ctx.quadraticCurveTo(0, -2, 32, 7); ctx.quadraticCurveTo(35, 12, 31, 14); ctx.quadraticCurveTo(0, 5, -31, 14); ctx.quadraticCurveTo(-35, 12, -32, 7); ctx.closePath(); fillStroke(ctx, '#8a5122', CUP_EDGE);
    ctx.restore();
  },
};

/** A maple leaf that the wind blew on the cheek. */
export const cheekleaf: SkinPart = {
  id: 'cheekleaf', anchor: 'eye-line', swatch: '#ff7a1f', clipToBody: true,
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    const width = Math.min(1, (f.bodyScale?.x ?? f.scale) / f.scale);
    ctx.translate(-18 * width, 2.6); ctx.scale(width * 0.2, 0.2); ctx.rotate(-0.5); ctx.lineJoin = ctx.lineCap = 'round';
    polygon(ctx, MAPLE_LEAF, '#fff3d6', '#fff3d6', 9); polygon(ctx, MAPLE_LEAF, '#ff7a1f', '#7a2408', 3.4);
    line(ctx, 0, 22, 0, -15, '#7a2408', 2.4); line(ctx, 0, 6, -14, -3, '#7a2408', 2.4); line(ctx, 0, 6, 14, -3, '#7a2408', 2.4);
    ctx.restore();
  },
};

const WOOL = '#c8472f', WOOL_EDGE = '#5e1a10', CREAM = '#ffeccb', MUSTARD = '#f0b02c', TEAL = '#1f7f86';
/** Warm knitted poncho with a point at the front, zigzag rows and a fringe. */
export const windponcho: SkinPart = {
  id: 'windponcho', anchor: 'body', swatch: WOOL, clipToBody: true,
  draw(ctx, f) {
    beginBody(ctx, f);
    const hem = (d: number): void => { ctx.lineTo(42, 14 + d); ctx.quadraticCurveTo(18, 24 + d, 0, 31 + d); ctx.quadraticCurveTo(-18, 24 + d, -42, 14 + d); };
    for (let x = -36; x <= 36; x += 4.5) { const y = 30.5 - Math.abs(x) * 0.42; line(ctx, x, y - 2, x, y + 6, WOOL_EDGE, 3.4); line(ctx, x, y - 2, x, y + 5.6, CREAM, 1.8); }
    ctx.beginPath(); ctx.moveTo(-42, -10); ctx.quadraticCurveTo(0, 0, 42, -10); hem(0); ctx.closePath(); fillStroke(ctx, WOOL, WOOL_EDGE);
    const band = (y: number, h: number, fill: string): void => { ctx.beginPath(); ctx.moveTo(-42, y - 17); ctx.quadraticCurveTo(-18, y - 7, 0, y); ctx.quadraticCurveTo(18, y - 7, 42, y - 17); ctx.lineTo(42, y - 17 + h); ctx.quadraticCurveTo(18, y - 7 + h, 0, y + h); ctx.quadraticCurveTo(-18, y - 7 + h, -42, y - 17 + h); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
    band(8, 5, TEAL); band(24, 4, MUSTARD);
    ctx.strokeStyle = CREAM; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = -9; i <= 9; i++) { const x = i * 4.4, y = 18.6 - Math.abs(x) * 0.4 + (i % 2 ? -2.4 : 2); if (i === -9) ctx.moveTo(x, y); else ctx.lineTo(x, y); } ctx.stroke();
    // rolled collar
    ctx.beginPath(); ctx.moveTo(-42, -12); ctx.quadraticCurveTo(0, 1, 42, -12); ctx.lineTo(42, -6); ctx.quadraticCurveTo(0, 7.4, -42, -6); ctx.closePath(); ctx.lineWidth = 1.6; fillStroke(ctx, MUSTARD, WOOL_EDGE);
    ctx.restore();
  },
};
