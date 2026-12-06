import { HAIR_BASE } from '../../../data/colors';
import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';
import { applyBeardFrame } from '../beard-frame';

// Coordinates at the mouth anchor: 12 px below the eye line. The upper mouth edge is at y ≈ 0…2, the lower eye edge at y ≈ −6:
// moustaches stay in y −5…3 (except Fu Manchu, whose ends fall beside the mouth to y 12) and leave the mouth clear.
// The base shape draws two halves; the shared moustache frame follows the facing side.

type Half = (ctx: CanvasRenderingContext2D) => void;

function mustache(id: string, half: Half): SkinPart {
  return {
    id,
    anchor: 'mouth', swatch: HAIR_BASE.fill,
    clipToBody: true,
    draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
      ctx.save(); applyBeardFrame(ctx, f);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
      const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
      for (const s of [1, -1]) { ctx.save(); ctx.scale(s, 1); half(ctx); fillStroke(ctx, fill, edge); ctx.restore(); }
      ctx.restore();
    },
  };
}

export const walrus = mustache('walrus', (ctx) => {
  ctx.beginPath(); ctx.moveTo(0, -3); ctx.quadraticCurveTo(7, -6, 14, -1); ctx.quadraticCurveTo(16, 4, 11, 3);
  ctx.quadraticCurveTo(6, 0, 0, 1); ctx.closePath();
});

export const handlebar = mustache('handlebar', (ctx) => {
  ctx.beginPath(); ctx.moveTo(0, -2); ctx.quadraticCurveTo(7, 0, 12, -1); ctx.quadraticCurveTo(16, -2, 15, -5);
  ctx.quadraticCurveTo(13, -2, 11, -3); ctx.quadraticCurveTo(6, -4, 0, -4); ctx.closePath();
});

export const pencil = mustache('pencil', (ctx) => {
  ctx.beginPath(); ctx.moveTo(0, -3.5); ctx.lineTo(10, -3.5); ctx.quadraticCurveTo(11.5, -2.6, 10, -1.6); ctx.lineTo(0, -1.6); ctx.closePath();
});

export const chevron = mustache('chevron', (ctx) => {
  ctx.beginPath(); ctx.moveTo(0, -4); ctx.quadraticCurveTo(6, -5, 9, -3); ctx.quadraticCurveTo(10, 0, 8, 2);
  ctx.quadraticCurveTo(4, 3, 0, 1); ctx.closePath();
});

export const fumanchu = mustache('fumanchu', (ctx) => {
  ctx.beginPath(); ctx.moveTo(0, -3); ctx.quadraticCurveTo(8, -3, 11, 0); ctx.lineTo(12, 12); ctx.lineTo(9.5, 12);
  ctx.quadraticCurveTo(8, 4, 5, 1.5); ctx.quadraticCurveTo(2, 1, 0, 0.5); ctx.closePath();
});
