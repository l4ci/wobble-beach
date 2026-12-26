import { ell, path, type PatternSpec } from './types';

/** Unicorn: broad pink waves on white with a few pale and strong pink dots; only light tones cross the face. */
export const unicorn: PatternSpec = {
  layers: [
    { fill: '#ffb3d6', shade: '#f590c0', shapes: [
      path('M-40 -100Q-24 -92 -14 -100T10 -99L40 -108L40 -96Q22 -86 6 -90T-22 -84L-40 -84Z'),
      path('M-44 -46Q-30 -56 -20 -45T4 -38T26 -43L46 -50L46 -34Q30 -26 14 -29T-12 -29T-44 -26Z'),
      path('M-46 -14Q-30 -24 -16 -14T12 -9T46 -18L46 2L-46 2Z'),
    ] },
    { fill: '#ffd9eb', shade: '#fbbfdc', shapes: [
      path('M-44 -38Q-30 -48 -18 -37T8 -32T46 -42L46 -36Q26 -26 8 -28T-18 -32T-44 -32Z'),
    ] },
    { fill: '#ff6fb0', shade: '#e84f97', shapes: [
      ell(-20, -64, 2.6), ell(-24, -22, 2.4), ell(4, -21, 2.8), ell(23, -24, 2.2), ell(-8, -4, 2.4), ell(20, -5, 2.6),
    ] },
  ],
};
