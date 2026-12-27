import { applyBodyTransform } from '../body-transform';
import { applyBeardFrame } from '../beard-frame';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';

const HAIR = '#f3f5fb', HAIR_EDGE = '#7e88a6', STRAND = '#bcc5da';
const ROBE = '#5b3fd0', ROBE_EDGE = '#2a1a7a', ROBE_DARK = '#432bab', GOLD = '#ffc83d', GOLD_EDGE = '#8a5a08';
/** Long thin beard: the lower half sways, as the Santa beard does. */
const STRENGTH = 0.5;

/** Long beard that runs to a curled point on the belly, with a drooping moustache. Narrow, so it is not the round Santa beard. */
export const wizardbeard: SkinPart = {
  id: 'wizardbeard', anchor: 'mouth', swatch: HAIR, clipToBody: true, swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBeardFrame(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = 1.4;
    const opening = f.expression === 'cheer' || f.expression === 'jump' || f.expression === 'smash' ? 10 : 7.5;
    const p = swingPath(ctx, f, [0, 14], [0, 28], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(-13, 5); p.quadraticCurveTo(-16, 15, -12, 23); p.quadraticCurveTo(-9, 34, 2, 42);
    p.quadraticCurveTo(5, 44, 7, 41); p.quadraticCurveTo(4, 39, 5, 35); p.quadraticCurveTo(12, 29, 13, 21); p.quadraticCurveTo(16, 14, 13, 5);
    ctx.lineTo(10, opening - 2); ctx.quadraticCurveTo(0, opening + 3, -10, opening - 2); ctx.closePath(); fillStroke(ctx, HAIR, HAIR_EDGE);
    ctx.strokeStyle = STRAND; ctx.lineWidth = 1.5;
    ctx.beginPath(); p.moveTo(-11, 12); p.quadraticCurveTo(-10, 23, -3, 31); p.moveTo(-4, 14); p.quadraticCurveTo(-3, 26, 2, 34);
    p.moveTo(4, 14); p.quadraticCurveTo(5, 23, 3, 29); p.moveTo(11, 11); p.quadraticCurveTo(11, 19, 8, 25); ctx.stroke();
    // moustache: two long locks that hang beside the mouth
    ctx.lineWidth = 1.3;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(0, -4.5); ctx.quadraticCurveTo(s * 9, -7, s * 14, 0); ctx.quadraticCurveTo(s * 16, 7, s * 19, 12);
      ctx.quadraticCurveTo(s * 11, 12, s * 9, 4); ctx.quadraticCurveTo(s * 6, 0, 0, -0.5); ctx.closePath(); fillStroke(ctx, HAIR, HAIR_EDGE);
    }
    ctx.restore();
  },
};

/** Purple robe in the colour of the wizard hat: flared hem, gold trim, gold stars and a moon beside the beard. */
export const wizardrobe: SkinPart = {
  id: 'wizardrobe', anchor: 'body', swatch: ROBE, clipToBody: true,
  drawBehind(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineWidth = 1.8;
    // flared hem beside the round body
    ctx.beginPath(); ctx.moveTo(-24, 6); ctx.quadraticCurveTo(-31, 24, -38, 39.5); ctx.quadraticCurveTo(0, 45, 38, 39.5); ctx.quadraticCurveTo(31, 24, 24, 6); ctx.closePath(); fillStroke(ctx, ROBE_DARK, ROBE_EDGE);
    ctx.beginPath(); ctx.moveTo(-35, 36.4); ctx.quadraticCurveTo(0, 41.6, 35, 36.4); ctx.strokeStyle = GOLD; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.restore();
  },
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = ROBE; ctx.fillRect(-42, -2, 84, 46);
    // folds
    ctx.strokeStyle = ROBE_DARK; ctx.lineWidth = 1.8;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 13, 9); ctx.quadraticCurveTo(s * 13, 25, s * 17, 40); ctx.stroke(); }
    // collar and hem in gold
    ctx.beginPath(); ctx.moveTo(-42, -3); ctx.lineTo(-42, 1); ctx.quadraticCurveTo(0, 9, 42, 1); ctx.lineTo(42, -3); ctx.quadraticCurveTo(0, 5, -42, -3); ctx.closePath(); ctx.lineWidth = 1.2; fillStroke(ctx, GOLD, GOLD_EDGE);
    ctx.beginPath(); ctx.moveTo(-40, 36); ctx.quadraticCurveTo(0, 41, 40, 36); ctx.strokeStyle = GOLD; ctx.lineWidth = 2.6; ctx.stroke();
    // stars: x, y, outer radius
    for (const [x, y, r] of [[-21, 12, 4.6], [-23, 28, 3.8], [23, 29, 4.2], [-8, 32, 3], [22, 14, 3.2]]) {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
      ctx.closePath(); ctx.lineWidth = 0.9; fillStroke(ctx, GOLD, GOLD_EDGE);
    }
    // crescent moon
    ctx.beginPath(); ctx.arc(-10, 19, 4.8, -0.9, 2.6); ctx.quadraticCurveTo(-9.5, 20, -7, 15.2); ctx.closePath(); fillStroke(ctx, GOLD, GOLD_EDGE);
    ctx.restore();
  },
};
