/** Code only a running online match needs (#2088), in its own chunk since #2980: a match on this device starts without it. */
import { createLockstep } from '../net/lockstep';
import { createRunner } from '../net/runner';
import { switchChannel } from '../net/switch-channel';
import { createPauseControl } from '../game/online-control';
import type { OnlineKit } from '../game/online-match';

/** The online match factories; the loader installs them into `game/online-match`. */
export const onlineKit: OnlineKit = { createLockstep, createRunner, createPauseControl, switchChannel };
