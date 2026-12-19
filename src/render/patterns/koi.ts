import { ell, path, type PatternSpec } from './types';

export const koi: PatternSpec = {
  layers: [
    { fill: '#fc582d', shade: '#e3341b', shapes: [
      ell(-16, -83, 9, 7),
      path('M-39 -38Q-20 -59 -6 -47T-4 -29Q-11 -24 -20 -27L-34 -21Z'),
      ell(15, -13, 15, 12, -0.5),
      ell(23, -42, 7),
    ] },
    { fill: '#202343', shade: '#121738', shapes: [
      ell(9, -38, 7, 6, -0.3),
      ell(-13, -12, 9, 5, 0.65),
      ell(-24, -51, 4.7),
      ell(21, -26, 4),
    ] },
    { fill: '#ffbd24', shade: '#f89328', shapes: [
      ell(-8, -33, 3.4),
      ell(-1, -18, 2.8),
      ell(16, -43, 2.2),
      ell(5, -6, 2.5),
    ] },
    { fill: '#fff2d6', shade: '#f9dabb', shapes: [
      path('M-26 -41Q-22 -35 -18 -41Q-22 -31 -26 -41M-17 -41Q-13 -35 -9 -41Q-13 -31 -17 -41M7 -15Q11 -9 15 -15Q11 -5 7 -15M16 -15Q20 -9 24 -15Q20 -5 16 -15'),
    ] },
  ],
};
