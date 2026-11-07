// Bundled into the og-image page by gen-seo-assets.mjs. Paints the two Play-card figures
// (same calls as paintPlayers in src/ui/screens/mode-select.ts) so the preview cannot drift.
import { PALETTES } from '../src/data/colors';
import { mkBlob } from '../src/sim/blob';
import { drawBlob } from '../src/render/blob';
import { resolveSkin } from '../src/render/skins/registry';

export function paintOgFigures(canvas: HTMLCanvasElement, spots: { x: number; y: number; scale: number }[]): void {
  const ctx = canvas.getContext('2d')!;
  const skin = resolveSkin({ id: 'bumps', parts: [] });
  [PALETTES.Blau, PALETTES.Orange].forEach((palette, side) => {
    const blob = mkBlob(0, palette.base, palette.patch, '');
    blob.y = 0;
    ctx.save();
    ctx.translate(spots[side].x, spots[side].y);
    ctx.scale(spots[side].scale, spots[side].scale);
    drawBlob(ctx, blob, side, {
      shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette, skin,
      look: { x: side === 0 ? 100 : -100, y: -70 },
      ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
    });
    ctx.restore();
  });
}
