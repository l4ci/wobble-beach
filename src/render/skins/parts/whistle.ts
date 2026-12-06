import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Referee whistle on a lanyard: V-shaped lanyard (variant colour), silver whistle with mouthpiece, directed via `facing` (mouthpiece points forward). */
export const whistle: SkinPart = {
  id: 'whistle',
  anchor: 'neck', swatch: '#2a2d3a',
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-14, -3); ctx.lineTo(0, 8); ctx.lineTo(14, -3);
    ctx.strokeStyle = f.tint?.edge ?? '#1b1b22'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.strokeStyle = f.tint?.fill ?? '#2a2d3a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.scale(f.facing, 1);
    ctx.strokeStyle = '#667587'; ctx.fillStyle = '#dce3ec'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.rect(-1, 7.5, 9, 3.6); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(-1, 9.3, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#667587'; ctx.beginPath(); ctx.arc(-1, 9.3, 1.1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
