import { expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { HEAD_SHAPES } from '../../../src/render/skins/head-shapes';
import { drawPartPass } from '../../../src/render/skins/part-pass';
import type { SkinPart } from '../../../src/render/skins/types';
import { recordingCanvas } from '../fx/recording-canvas';

// Records the canvas calls in order; the part's own passes log a marker instead of drawing.
function calls(pass: 'behind' | 'front', clipped = true): string[] {
  const log: string[] = [];
  const { ctx } = recordingCanvas({ keepState: false, onCall: (op) => { log.push(op); } });
  const part: SkinPart = {
    id: 'probe', anchor: 'body', swatch: '#000000', clipToBody: true,
    drawBehind: () => { log.push('drawBehind'); }, draw: () => { log.push('draw'); }, drawOver: () => { log.push('drawOver'); },
  };
  const g = blobGeometry({ wob: 0, sway: 0, shrinkT: 0, wobT: 0 }, 0, 0);
  const frame = anchorFrames(g, 0, 0, 0, PALETTES.Orange, 0).body;
  drawPartPass(ctx, part, frame, pass, clipped ? { g, shape: HEAD_SHAPES.bumps!, x: 0, y: 0 } : undefined);
  return log;
}

// #1729: the shark's back fin is rear artwork outside the silhouette. The rear pass lies under the body fill, so a clip
// there would only hide it; a clipped part clips its front pass alone.
it('clips a clipToBody part in the front pass only', () => {
  expect(calls('front')).toContain('clip');
  expect(calls('front').indexOf('clip')).toBeLessThan(calls('front').indexOf('draw'));
  expect(calls('behind')).toEqual(['drawBehind']);
});

// #2969: arms, wings and feet lie on the suit and end outside the silhouette, so they come after the clip is gone.
it('draws the limbs of a clipToBody part after the suit and outside its clip', () => {
  const log = calls('front');
  expect(log.slice(log.indexOf('draw')).filter(op => op === 'restore' || op === 'clip' || op === 'drawOver')).toEqual(['restore', 'drawOver']);
  expect(calls('behind')).not.toContain('drawOver');
});

// The contact sheet measures the slot frame and the mirror image without a body; the limbs must be in that picture too.
it('draws the limbs without a body to clip to', () => {
  expect(calls('front', false)).toEqual(['draw', 'drawOver']);
});
