import type { SeasonId } from '../../data/seasons';
import { gulls } from './gulls';
import { swallows } from './swallows';
import { heron } from './heron';
import { plane } from './plane';
import { ufo } from './ufo';
import { rocket } from './rocket';
import { satellite } from './satellite';
import { meteor } from './meteor';
import { sail } from './sail';
import { row } from './row';
import { cruise } from './cruise';
import { fish } from './fish';
import { worm } from './worm';
import { octopus } from './octopus';
import { jellyfish } from './jellyfish';
import { crab } from './crab';
import { turtle } from './turtle';
import { kite } from './kite';
import { dolphin } from './dolphin';
import { whale } from './whale';
import { castle } from './castle';
import { seal } from './seal';
import { bats } from './bats';
import { hedgehog } from './hedgehog';
import { pumpkins } from './pumpkins';
import { fireworks } from './fireworks';
import { heartBirds } from './heartBirds';
import { rainbow } from './rainbow';
import { fireflies } from './fireflies';
import { santa } from './santa';
import { partyCrab } from './partyCrab';
import { bunny } from './bunny';
import { snowman } from './snowman';
import { clam } from './clam';
import { starfish } from './starfish';
import { hermitCrab } from './hermitCrab';
import type { GimmickDef, GimmickType } from './types';

/**
 * One row per type, in the original spawn-list order, with new types appended: it fixes which type a given `rng.next()` picks, so keep it.
 * Types with weight 0 appear only through NIGHT_SWAP, SEASON_SWAP or a forced spawn; adding a weighted type changes the pool distribution.
 * Sea gimmicks need the sea effect.
 */
export const GIMMICKS = {
  gulls,
  swallows,
  heron,
  plane,
  ufo,
  rocket,
  satellite,
  meteor,
  sail,
  row,
  cruise,
  fish,
  worm,
  crab,
  turtle,
  kite,
  dolphin,
  whale,
  castle,
  seal,
  bats,
  hedgehog,
  pumpkins,
  fireworks,
  heartBirds,
  rainbow,
  fireflies,
  santa,
  partyCrab,
  bunny,
  snowman,
  clam,
  starfish,
  hermitCrab,
  jellyfish,
  octopus,
} satisfies { [K in GimmickType]: GimmickDef<K> };

/** Night swap, applied after the unchanged day draw: `rng.next()` use stays the same as by day. */
export const NIGHT_SWAP: Partial<Record<GimmickType, GimmickType>> = { gulls: 'bats', swallows: 'bats', heron: 'bats', turtle: 'hedgehog' };
/** Applied after the night swap without drawing another random value. Forced spawns bypass both tables. */
export const SEASON_SWAP: Record<SeasonId, Partial<Record<GimmickType, GimmickType>>> = {
  newYear: { rocket: 'fireworks', crab: 'partyCrab' }, valentine: { gulls: 'heartBirds' },
  stPatrick: { kite: 'rainbow' }, easter: { turtle: 'bunny' }, midsummer: { bats: 'fireflies' },
  halloween: { castle: 'pumpkins', heron: 'bats' }, christmas: { plane: 'santa' }, winter: { seal: 'snowman' },
  spring: {}, summer: {}, autumn: {},
  weekFairy: {}, weekSpace: {}, weekOcean: {}, weekChampions: {}, weekHeroes: {}, weekTime: {},
};
export const SPAWN_POOL = (Object.keys(GIMMICKS) as GimmickType[]).flatMap(t => Array<GimmickType>(GIMMICKS[t].weight).fill(t));
