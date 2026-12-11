import { describe, expect, it, vi } from 'vitest';
import * as geometry from '../../../src/render/skins/geometry';
import { PALETTES } from '../../../src/data/colors';
import { SLOT_FRAMES } from '../../../src/render/skins/fit';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { SHEET_STATES, tileView, sheetTiles, itemsOfPart } from '../../../src/render/skins/sheet';
import type { Anchor } from '../../../src/render/skins/types';

describe('contact sheet viewport', () => {
  it('names the actual deformations', () => {
    expect(SHEET_STATES.find(s => s.wob === 0.3)?.label).toBe('gestaucht');
    expect(SHEET_STATES.find(s => s.wob === -0.28)?.label).toBe('gestreckt');
  });
  it('plans states, opposite facing, further shapes and variants without duplicate base tiles', () => {
    const tiles = sheetTiles(itemsOfPart('cap').slice(0, 2), ['bumps', 'plain']);
    expect(tiles.map(t => t.label)).toEqual(['ruhe', 'gestaucht', 'gestreckt', 'neigung −', 'neigung +', 'schrumpf', 'mix', 'opposite', 'plain', 'cap:rot']);
    expect(tiles.filter(t => t.idx === 1)).toHaveLength(1);
    expect(new Set(tiles.map(t => `${t.item}/${t.state}/${t.idx}/${t.shape}`)).size).toBe(10);
  });
  it('adds full-deflection swing tiles for both facings only to parts with a loose piece (#2302)', () => {
    const tiles = sheetTiles(itemsOfPart('scarf').slice(0, 1), ['bumps']);
    expect(tiles.filter(t => t.swing).map(t => [t.label, t.idx])).toEqual([['swing ▶', 0], ['swing ◀', 1]]);
    expect(sheetTiles(itemsOfPart('cap').slice(0, 1), ['bumps']).some(t => t.swing)).toBe(false);
  });
  it.each(Object.keys(SLOT_FRAMES) as Anchor[])('shows the whole slot frame of %s in every state', (anchor) => {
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

it('keeps the scalar eye-line crop when optional body axes are exposed', () => {
  const actual = tileView('eye-line');
  const anchorFrames = geometry.anchorFrames;
  const spy = vi.spyOn(geometry, 'anchorFrames').mockImplementation((...args) => {
    const frames = anchorFrames(...args);
    return { ...frames, 'eye-line': { ...frames['eye-line'], bodyScale: undefined } };
  });
  try {
    // Body axes support cheek spacing; existing eyewear retains its scalar crop.
    expect(actual).toEqual(tileView('eye-line'));
  } finally { spy.mockRestore(); }
});
