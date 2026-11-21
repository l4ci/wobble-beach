import type { PatternSpec } from './types';

/** Pastel rainbow: a smooth gradient from soft pink at the head through yellow and mint to lavender at the feet. */
export const pastelRainbow: PatternSpec = {
  layers: [],
  gradient: {
    fill: [[0, '#ffb8cc'], [0.22, '#ffd3aa'], [0.42, '#fff0a3'], [0.62, '#c6f0c6'], [0.81, '#b8dbff'], [1, '#d4c4ff']],
    shade: [[0, '#f08faa'], [0.22, '#f2b37e'], [0.42, '#efd772'], [0.62, '#98d89a'], [0.81, '#8dbff0'], [1, '#ae9af0']],
  },
};
