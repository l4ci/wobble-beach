import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat } from './hat';
import { dot, paint } from '../../drawing-primitives';

const EDGE = '#472774', FRILL = '#ff94e4', HEM = '#9bfdf8';

export const jellyhood: SkinPart = {
  id: 'jellyhood', anchor: 'head-top', swatch: FRILL,
  draw(ctx, f) {
    beginHat(ctx, f, true);
    for (const side of [-1, 1]) {
      ctx.save(); ctx.scale(side, 1);
      ctx.beginPath(); ctx.moveTo(21, 0); ctx.bezierCurveTo(18, 8, 31, 9, 25, 16);
      ctx.quadraticCurveTo(32, 17, 31, 11); ctx.quadraticCurveTo(29, 5, 28, 1);
      ctx.closePath(); paint(ctx, '#ce7bea', EDGE); ctx.restore();
    }
    const bell = ctx.createLinearGradient(0, -30, 0, 5);
    bell.addColorStop(0, '#61fbfc'); bell.addColorStop(1, '#b389fd');
    ctx.beginPath(); ctx.moveTo(-31, 1); ctx.bezierCurveTo(-30, -19, -15, -31, 0, -30);
    ctx.quadraticCurveTo(28, -30, 31, 1); ctx.closePath(); paint(ctx, bell, EDGE, 2.1);
    ctx.beginPath(); ctx.moveTo(-31, 1);
    ctx.quadraticCurveTo(-27, -5, -21, -2); ctx.quadraticCurveTo(-13, -8, -6, -2);
    ctx.quadraticCurveTo(1, -7, 9, -2); ctx.quadraticCurveTo(17, -8, 23, -2); ctx.quadraticCurveTo(29, -6, 31, 1);
    ctx.quadraticCurveTo(27, 8, 20, 3); ctx.quadraticCurveTo(13, 10, 5, 4);
    ctx.quadraticCurveTo(-4, 10, -11, 4); ctx.quadraticCurveTo(-18, 10, -24, 4); ctx.quadraticCurveTo(-29, 6, -31, 1);
    paint(ctx, FRILL, EDGE);
    ctx.beginPath(); ctx.moveTo(-20, -14); ctx.quadraticCurveTo(-14, -23, -5, -24);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.6; ctx.stroke();
    for (const [x, y, r] of [[-21, -9, 2], [13, -16, 3.6], [20, -10, 2], [7, -9, 1.8], [-9, -10, 3.3]]) dot(ctx, x, y, r, '#ebffff');
    ctx.restore();
  },
};

export const jellyskirt: SkinPart = {
  id: 'jellyskirt', anchor: 'body', swatch: HEM, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    const skirt = ctx.createLinearGradient(0, -5, 0, 42);
    skirt.addColorStop(0, '#79fbf7'); skirt.addColorStop(1, '#6c4adc');
    ctx.fillStyle = skirt; ctx.fillRect(-42, -1, 84, 45);
    ctx.beginPath();
    for (let x = -30; x < 40; x += 12) {
      ctx.moveTo(x, 7); ctx.quadraticCurveTo(x - 6, 14, x, 23); ctx.quadraticCurveTo(x + 6, 32, x, 41);
    }
    ctx.strokeStyle = '#5743b1'; ctx.lineWidth = 5.3; ctx.stroke();
    ctx.strokeStyle = '#ff9fe7'; ctx.lineWidth = 2.9; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-40, 0);
    for (let x = -40; x < 40; x += 20) ctx.quadraticCurveTo(x + 10, -5, x + 20, 0);
    ctx.lineTo(40, 9);
    for (let x = 40; x > -40; x -= 20) ctx.quadraticCurveTo(x - 10, 18, x - 20, 9);
    ctx.closePath(); paint(ctx, HEM, EDGE);
    for (let x = -26; x < 31; x += 11) dot(ctx, x, 5, 1.9, '#fff');
    ctx.restore();
  },
};
