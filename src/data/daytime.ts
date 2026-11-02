import type { Rng } from '../sim/rng';

/** Tageszeit eines Satzes; pro Satz zufällig, dann fest. Mittag ist der Legacy-Stand. */
export type Daytime = 'dawn' | 'noon' | 'afternoon' | 'dusk' | 'night' | 'deepnight';
export const DAYTIMES: readonly Daytime[] = ['dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'];
/** Gewicht in Sechzehnteln: je 3 für die vier Tag-Zeiten, je 2 (1/8) für Nacht und tiefe Nacht. */
const WEIGHTS: Record<Daytime, number> = { dawn: 3, noon: 3, afternoon: 3, dusk: 3, night: 2, deepnight: 2 };

/** Zieht genau einen Rng-Wert. */
export function pickDaytime(rng: Rng): Daytime {
  let k = Math.floor(rng.next() * 16);
  for (const d of DAYTIMES) { if (k < WEIGHTS[d]) return d; k -= WEIGHTS[d]; }
  return 'deepnight';
}

/** Nacht und tiefe Nacht: Nacht-Gimmicks statt der Tag-Auswahl. */
export const isNight = (d: Daytime): boolean => d === 'night' || d === 'deepnight';
