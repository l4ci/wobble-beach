import type { Session } from '../game/state';
import { attachMoves } from '../input/moves';
import type { InputApi } from '../input/types';
import { preferredInputs } from '../profile/input-selection';
import { MOVES } from '../sim/moves';
import { installMoves } from '../sim/moves-port';
import { localStorageKv } from '../storage/local-storage-repository';
import type { PlaytestFeedbackPort } from '../ui/contracts/playtest';
import { localInputCapabilities } from '../ui/device';
import { accountApiOrigin } from './account-service';
import { createPlaytestVotes } from './playtest-votes';

/** The code only a playtest match needs (#2982): the moves of the simulation and their controls. Loads with the playtest card. */
export function installPlaytest(input: Pick<InputApi, 'installMoves'>, on: () => boolean): void {
  installMoves(MOVES);
  input.installMoves(attachMoves, on);
}

/** The way to give an opinion, or null in a build without a server. */
export function playtestFeedback(s: Pick<Session, 'inputPreferences' | 'profile' | 'playtestNumbers'>): PlaytestFeedbackPort | null {
  const origin = accountApiOrigin(import.meta.env.VITE_API_ORIGIN, location.origin);
  if (origin === null) return null;
  return createPlaytestVotes({
    origin, kv: localStorageKv(), fetch: (url, init) => fetch(url, { referrerPolicy: 'no-referrer', ...init }), newId: () => crypto.randomUUID(), offline: () => !navigator.onLine,
    time: () => performance.now(), useNumbers: numbers => { s.playtestNumbers = numbers; },
    device: () => preferredInputs(s.inputPreferences, s.profile?.id ?? null, localInputCapabilities())[0],
  });
}
