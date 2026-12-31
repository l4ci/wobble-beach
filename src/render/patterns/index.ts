import type { Palette, PatternId } from '../../data/colors';
import type { PatternSpec } from './types';
import { sunset } from './sunset';
import { camouflage } from './camouflage';
import { zebra } from './zebra';
import { leopard } from './leopard';
import { pastelRainbow } from './pastel-rainbow';
import { giraffe } from './giraffe';
import { cow } from './cow';
import { tiger } from './tiger';
import { dalmatian } from './dalmatian';
import { frog } from './frog';
import { confetti } from './confetti';
import { hearts } from './hearts';
import { clover } from './clover';
import { easterEggs } from './easter-eggs';
import { skeleton } from './skeleton';
import { zombie } from './zombie';
import { gingerbread } from './gingerbread';
import { frost } from './frost';
import { shorebreak } from './shorebreak';
import { koi } from './koi';
import { unicorn } from './unicorn';
import { meadow, sundae, leaffall } from './seasons';

/** Every body pattern (#1273), one file per pattern; `PALETTES[name].pattern` names the entry. */
export const PATTERNS: Record<PatternId, PatternSpec> = {
  sunset,
  camouflage,
  zebra,
  leopard,
  pastelrainbow: pastelRainbow,
  giraffe,
  cow,
  tiger,
  dalmatian,
  frog,
  confetti,
  heart: hearts,
  clover,
  easteregg: easterEggs,
  skeleton,
  zombie,
  gingerbread,
  frostedice: frost,
  shorebreak,
  koi,
  unicorn, meadow, sundae, leaffall,
};

/** Pattern of a palette, or undefined for plain colours. */
export const patternOf = (palette: Palette): PatternSpec | undefined => (palette.pattern === undefined ? undefined : PATTERNS[palette.pattern]);
