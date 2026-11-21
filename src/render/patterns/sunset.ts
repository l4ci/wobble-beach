import type { PatternSpec } from './types';

/** Sunset: a smooth sky gradient from evening pink at the head to warm yellow at the feet. */
export const sunset: PatternSpec = {
  layers: [],
  gradient: {
    fill: [[0, '#d64f86'], [0.3, '#f2657a'], [0.55, '#ff8a4c'], [0.8, '#ffb347'], [1, '#ffd862']],
    shade: [[0, '#a8336a'], [0.3, '#cf4560'], [0.55, '#e8692c'], [0.8, '#e8932a'], [1, '#e8b83a']],
  },
};
