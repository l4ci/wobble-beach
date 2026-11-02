import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { SLOT_FRAMES } from '../../../src/render/skins/fit';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { SHEET_STATES, tileView } from '../../../src/render/skins/sheet';
import type { Anchor } from '../../../src/render/skins/types';

describe('Kontaktbogen-Sichtfenster', () => {
  it.each(Object.keys(SLOT_FRAMES) as Anchor[])('zeigt den ganzen Slot-Rahmen von %s in jedem Zustand', (anchor) => {
    const v = tileView(anchor), fr = SLOT_FRAMES[anchor], h = v.size / 2;
    for (const s of SHEET_STATES) for (const idx of [0, 1] as const) {
      const f = anchorFrames(blobGeometry({ wob: s.wob, wobT: 0, sway: s.sway, shrinkT: s.shrinkT }, 0, 0), 0, 0, idx, PALETTES.Orange, 0)[anchor];
      for (const [lx, ly] of [[fr.x0, fr.y0], [fr.x1, fr.y0], [fr.x0, fr.y1], [fr.x1, fr.y1]]) {
        const wx = f.x + f.scale * (Math.cos(f.rot) * lx - Math.sin(f.rot) * ly), wy = f.y + f.scale * (Math.sin(f.rot) * lx + Math.cos(f.rot) * ly);
        expect(Math.abs(wx - v.cx), `${anchor} ${s.label} x`).toBeLessThanOrEqual(h);
        expect(Math.abs(wy - v.cy), `${anchor} ${s.label} y`).toBeLessThanOrEqual(h);
      }
    }
  });
});
