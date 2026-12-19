import { ell, path, type PatternSpec } from './types';

export const shorebreak: PatternSpec = {
  gradient: {
    fill: [[0, '#79f8de'], [0.54, '#2fd1d9'], [1, '#1562ce']],
    shade: [[0, '#3eb8c9'], [1, '#1a429b']],
  },
  layers: [
    { fill: '#fcfff2', shade: '#b1eeec', shapes: [
      path('M-37 -45Q-19 -16 -3 -36C7 -47 22 -50 29 -40Q17 -45 15 -35Q14 -29 23 -35Q17 -23 10 -27Q4 -30 11 -40Q4 -39 1 -31Q-10 -9 -36 -30Z'),
      ell(-12, -44, 2.7),
      ell(-18, -50, 1.75),
      ell(-6, -47, 1.8),
    ] },
    { fill: '#226cd5', shade: '#163f95', shapes: [
      path('M-40 -35Q-18 -9 2 -27Q15 -16 35 -32V5H-36Z'),
    ] },
    { fill: '#35dbe5', shade: '#15b6da', shapes: [
      path('M-32 -19Q-20 -9 -1 -18Q13 -26 33 -13Q14 -21 0 -13Q-18 -3 -32 -19Z'),
      ell(13, -9, 2.4),
    ] },
  ],
};
