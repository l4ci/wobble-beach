import { t } from '../i18n';

/** Browser facts that decide the two-player mode lock (collected in `deviceEnv()`, ui/device.ts). */
export interface TwoPlayerEnv {
  /** Coarse pointers only: neither `any-pointer:fine` nor `any-hover:hover`. */
  coarseOnly: boolean;
  /** Shorter viewport side in CSS px. */
  shortSide: number;
  /** Number of connected gamepads. */
  gamepads: number;
}

/** Below this short side (CSS px) a device with a coarse pointer counts as a smartphone. */
export const PHONE_SHORT_SIDE = 600;

/** Two people cannot share a smartphone without a second input device (#79): 1v1 and the local tournament (`needsTwoPeople`, #3164). */
export function twoPlayerLock(env: TwoPlayerEnv): { locked: boolean; reason: string | null } {
  const locked = env.coarseOnly && env.shortSide < PHONE_SHORT_SIDE && env.gamepads === 0;
  return { locked, reason: locked ? t('menu.twoPlayerLock') : null };
}
