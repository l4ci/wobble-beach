import type { Palette, PatternId } from '../../data/colors';
import type { PatternSpec } from './types';
import { sunset } from './sunset';
import { camouflage } from './camouflage';
import { zebra } from './zebra';

/** Every body pattern (#1273), one file per pattern; `PALETTES[name].pattern` names the entry. */
export const PATTERNS: Record<PatternId, PatternSpec> = {
  sunset,
  camouflage,
  zebra,
};

/** Pattern of a palette, or undefined for plain colours. */
export const patternOf = (palette: Palette): PatternSpec | undefined => (palette.pattern === undefined ? undefined : PATTERNS[palette.pattern]);
