import { decodeChallengeRules } from '@wobble/shared';
import { PLAIN_INPUT_BOUNDS, ONLINE_LEVEL, scanInputBody } from '@wobble/shared/match';
import type { Verifier } from './match-verifier';
import type { TourLog } from './tournament-rooms';

/** Plays a tournament match again from one device's log (#2892), inside the bounded verifier: its winner, or null when the log does not end in the state it claims. */
export async function winnerOfLog(verifier: Verifier, { rules: code, seed, length, sum, body }: TourLog): Promise<0 | 1 | null> {
  const rules = decodeChallengeRules(code);
  if (!rules || !scanInputBody(body, length, PLAIN_INPUT_BOUNDS)) return null;
  const outcome = await verifier.run(slot => slot.resimulate({ seed, rules: { mode: 'online', level: ONLINE_LEVEL, ...rules } }, body, length));
  return outcome.finish && outcome.ticks === length && outcome.checksum >>> 0 === sum ? outcome.finish.winner : null;
}
