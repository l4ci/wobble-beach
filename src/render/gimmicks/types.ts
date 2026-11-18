import type { Rng } from '../../sim/rng';

export interface SkyEnv { dark: string; rng: Rng; sea: boolean }
/** `far`: the pass behind the sea fill; otherwise the pass in front of it. */
export interface SeaEnv { far: boolean }
export interface SandEnv { frame: number; enabled?: boolean }
