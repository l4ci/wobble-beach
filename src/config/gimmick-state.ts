/** Mutable decor data shared by the host, effects and renderer. No effect logic. */
export interface Point { x: number; y: number }
export interface Curve { p0: Point; p1: Point; p2: Point }

export type BatsFields = { v: number; n: number };
export type BunnyFields = { v: number };
export type CastleFields = { fall: number };
export interface ShellDecoration { x: number; y: number; shape: 'fan' | 'spiral' | 'urchin' | 'sandDollar'; color: string; size: number; angle: number }
export type ClamFields = { opening: number; pearl: boolean };
export type HermitCrabFields = { v: number; hiding: number };
export type CrabVariant = 'red' | 'blue' | 'purple' | 'olive' | 'gold';
export type CrabFields = { v: number; variant: CrabVariant };
export type CruiseFields = { v: number; sinking?: { elapsed: number } };
export type DolphinFields = { v: number; jumps: number };
export type FirefliesFields = Record<never, never>;
export type FireworksFields = Record<never, never>;
export type JellyfishFields = { v: number; night: boolean };
export type FishFields = Record<never, never>;
export type GullsFields = { v: number; n: number };
export type HeartBirdsFields = { v: number };
export type HedgehogFields = { v: number };
export type HeronFields = { v: number };
export type KiteFields = { v: number; col: string[]; cut?: { elapsed: number; curve: Curve; u: number; point: Point; body: Point; angle: number; boat: Point; gap: number } };
export type MeteorFields = { v: number; vy: number; trail: { x: number; y: number; t: number }[] };
export type OctopusFields = { sink?: number };
export type PartyCrabFields = { v: number };
export type PlaneFields = { v: number };
export type PumpkinsFields = Record<never, never>;
export type RainbowFields = Record<never, never>;
export type RocketFields = { v: number; vy: number; trail: { x: number; y: number; t: number }[] };
export type RowFields = { v: number; hull: string };
export type SailFields = { v: number; sail: string; hull: string; size: number };
export type SantaFields = { v: number };
export type SatelliteFields = { v: number };
export type SealFields = { snort: number };
export type SnowmanFields = Record<never, never>;
export type StarfishFields = { angle: number; turn: number };
export type SwallowsFields = { v: number; n: number };
export type TurtleFields = { v: number };
export type UfoFields = { v: number };
export type WhaleFields = Record<never, never>;
export type WormFields = Record<never, never>;

export interface GimmickBase {
  dir: number; t: number; x: number; y: number; done: boolean;
  /** Absent until the first interaction, as in legacy decor state. */
  scare?: number; wave?: number;
  /** Distance of a sea gimmick: 0 at the horizon, 1 close to the beach (`fx/sea-depth.ts`). Absent on the others. */
  depth?: number;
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
  jellyfish: JellyfishFields;
  octopus: OctopusFields;
  worm: WormFields;
  crab: CrabFields;
  clam: ClamFields;
  starfish: StarfishFields;
  hermitCrab: HermitCrabFields;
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
