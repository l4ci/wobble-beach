import type { FxFlags } from '../../config/types';
import type { SeasonId } from '../../data/seasons';
import type { Rng } from '../../sim/rng';
import type { FxState } from '../state';
import type { GullsFields } from './gulls';
import type { SwallowsFields } from './swallows';
import type { HeronFields } from './heron';
import type { PlaneFields } from './plane';
import type { UfoFields } from './ufo';
import type { RocketFields } from './rocket';
import type { SatelliteFields } from './satellite';
import type { MeteorFields } from './meteor';
import type { SailFields } from './sail';
import type { RowFields } from './row';
import type { CruiseFields } from './cruise';
import type { FishFields } from './fish';
import type { WormFields } from './worm';
import type { CrabFields } from './crab';
import type { TurtleFields } from './turtle';
import type { KiteFields } from './kite';
import type { DolphinFields } from './dolphin';
import type { WhaleFields } from './whale';
import type { CastleFields } from './castle';
import type { SealFields } from './seal';
import type { BatsFields } from './bats';
import type { HedgehogFields } from './hedgehog';
import type { PumpkinsFields } from './pumpkins';
import type { FireworksFields } from './fireworks';
import type { HeartBirdsFields } from './heartBirds';
import type { RainbowFields } from './rainbow';
import type { FirefliesFields } from './fireflies';
import type { SantaFields } from './santa';
import type { PartyCrabFields } from './partyCrab';
import type { BunnyFields } from './bunny';
import type { SnowmanFields } from './snowman';

export interface GimmickBase {
  dir: number; t: number; x: number; y: number; done: boolean;
  /** Absent until the first interaction, as in legacy decor state. */
  scare?: number; wave?: number;
}
interface GimmickFields {
  gulls: GullsFields;
  swallows: SwallowsFields;
  heron: HeronFields;
  plane: PlaneFields;
  ufo: UfoFields;
  rocket: RocketFields;
  satellite: SatelliteFields;
  meteor: MeteorFields;
  sail: SailFields;
  row: RowFields;
  cruise: CruiseFields;
  fish: FishFields;
  worm: WormFields;
  crab: CrabFields;
  turtle: TurtleFields;
  kite: KiteFields;
  dolphin: DolphinFields;
  whale: WhaleFields;
  castle: CastleFields;
  seal: SealFields;
  bats: BatsFields;
  hedgehog: HedgehogFields;
  pumpkins: PumpkinsFields;
  fireworks: FireworksFields;
  heartBirds: HeartBirdsFields;
  rainbow: RainbowFields;
  fireflies: FirefliesFields;
  santa: SantaFields;
  partyCrab: PartyCrabFields;
  bunny: BunnyFields;
  snowman: SnowmanFields;
}
export type GimmickType = keyof GimmickFields;
export type Gimmick = { [K in GimmickType]: GimmickBase & { type: K } & GimmickFields[K] }[GimmickType];
/** The gimmick(s) of one or more kinds. */
export type GimmickOf<K extends GimmickType> = Extract<Gimmick, { type: K }>;
export type GimmickLayer = 'sky' | 'sea' | 'sand';

export interface GimmickEnv {
  fx: Pick<FxFlags, 'gimmicks' | 'sea' | 'particles'>;
  view: { x0: number; x1: number; y0: number };
  /** Nachts ersetzt die Zufallsauswahl Möwen/Schwalben/Reiher durch Fledermäuse und die Schildkröte durch einen Igel. */
  night?: boolean;
  seasons?: readonly SeasonId[];
  reducedMotion?: boolean;
}

/** What a kind's tick may touch besides its own gimmick. */
export interface GimmickStep { st: FxState; rng: Rng; fx: GimmickEnv['fx']; view: GimmickEnv['view'] }

/** Fields of a fresh gimmick that are already drawn: kind, direction, entry x. */
export type SpawnBase<K extends GimmickType> = { type: K; dir: number; t: number; x: number; done: boolean };

/**
 * Everything the fx side knows about one kind: its row in the spawn table, how it spawns and how it ticks
 * (after the shared bookkeeping: age, scare/wave countdown). Drawing lives in `render/gimmicks/<kind>.ts`.
 */
export interface GimmickDef<K extends GimmickType> {
  /** Entries in the random spawn draw; 0 = only by swap or force. */
  weight: number;
  /** Travels along x with `v`. */
  moving: boolean;
  layer: GimmickLayer;
  /** Draws from `rng` in a fixed order: the order is part of the replay. */
  spawn(base: SpawnBase<K>, rng: Rng, env: GimmickEnv): GimmickOf<K>;
  /** Runs first; true skips the rest of this tick (the gimmick is in an end sequence). */
  preempt?(g: GimmickOf<K>): boolean;
  /** Multiplier on the x step of a moving gimmick. Default 1. */
  speed?(g: GimmickOf<K>): number;
  /** Kind-specific tick after the shared x step and before the off-screen check. */
  advance?(g: GimmickOf<K>, c: GimmickStep): void;
}
