import { ell, poly, type PatternSpec } from './types';

export const confetti: PatternSpec = {
  layers: [
    { fill: '#f04b75', shade: '#cb2054', shapes: [
      poly(-23, -53, -20, -56, -13, -50, -16, -47),
      poly(8, -25, 17, -29, 19, -24, 10, -21),
      ell(-18, -16, 3.3),
      ell(17, -43, 2.9),
    ] },
    { fill: '#7746dc', shade: '#5433b1', shapes: [
      poly(-15, -29, -10, -30, -7, -20, -12, -19),
      poly(-1, -45, 3, -46, 8, -40, 4, -39),
      ell(25, -35, 3.2),
      ell(6, -6, 3),
    ] },
    { fill: '#00aec4', shade: '#008ea7', shapes: [
      ell(-19, -36, 3.7),
      poly(-3, -8, 0, -12, 8, -17, 9, -12),
      poly(22, -14, 18, -16, 22, -24, 26, -22),
      ell(-9, -45, 3),
    ] },
    { fill: '#ffae0a', shade: '#fa8514', shapes: [
      poly(-3, -33, -2, -38, 8, -36, 7, -31),
      ell(0, -24, 3),
      poly(-25, -20, -28, -23, -22, -29, -19, -25),
      ell(16, -10, 2.7),
    ] },
  ],
};
