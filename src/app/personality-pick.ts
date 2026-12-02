import { drawPersonalities, type PersonalityPick } from '../game/match-rules';
import type { Session } from '../game/state';

/** The app-owned draw of a bot personality (#1724): game/ draws no random number of its own. */
export const pickPersonality: PersonalityPick = pool => pool[Math.floor(Math.random() * pool.length)]!;

/** Fills the queue of personality draws at boot, so the first Random match already plays a drawn personality. */
export function seedPersonalityDraws(s: Session, pick: PersonalityPick = pickPersonality): void {
  s.personalityDraws = [drawPersonalities(pick), drawPersonalities(pick)];
}
