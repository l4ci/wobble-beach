import { countryFlag, countryCode, countryName } from '../data/countries';
import type { GameMode } from '../config/rules';
import { t } from '../i18n';
import { accessibleBotLabel, botDifficultyName, botLabel } from './bot-label';

/** Browser-free identity of one side: raw name plus display metadata, never a decorated string. */
export type Participant =
  | { kind: 'human'; name: string; country: string | null; level: number | null }
  | { kind: 'bot'; name: string; difficulty: number };

/** `showLevel` is the local progression policy (false in Purist): it hides the whole level suffix, also the unknown marker. */
export interface LabelPolicy {
  showLevel: boolean;
  /** false = humans show the plain name (no flag, no level, no unknown placeholders). Default true. Local matches with a profile-less player (#467). */
  showIdentity?: boolean;
}

/** Local matches (bot or 2p) show flag and level only when every human side has a profile; online and tournament keep their own data. */
export function showLocalIdentity(mode: GameMode, hasProfile: readonly boolean[]): boolean {
  return (mode !== 'bot' && mode !== '2p') || hasProfile.every(Boolean);
}

const flagOf = (p: { country: string | null }): string => countryFlag(p.country === null ? 'XX' : countryCode(p.country, 'XX'));

/** `🇩🇪 Name (Lv 4)` for a human, `🤖 Name (Hard)` for a bot. Name spelling and case stay untouched. */
export function participantLabel(p: Participant, policy: LabelPolicy): string {
  if (p.kind === 'bot') return botLabel(p.name, botDifficultyName(p.difficulty));
  if (policy.showIdentity === false) return p.name;
  const suffix = policy.showLevel ? ` (${p.level === null ? t('participant.level.unknown') : t('participant.level', { n: p.level })})` : '';
  return `${flagOf(p)} ${p.name}${suffix}`;
}

/** Spoken equivalent; it never relies on how a platform pronounces an emoji. */
export function accessibleParticipantLabel(p: Participant, policy: LabelPolicy): string {
  if (p.kind === 'bot') return accessibleBotLabel(p.name, botDifficultyName(p.difficulty));
  if (policy.showIdentity === false) return p.name;
  const known = p.country !== null && countryCode(p.country, 'XX') !== 'XX';
  const country = known ? t('participant.country.say', { country: countryName(countryCode(p.country, 'XX')) }) : t('participant.country.say.unknown');
  const level = !policy.showLevel ? '' : `, ${p.level === null ? t('participant.level.say.unknown') : t('participant.level.say', { n: p.level })}`;
  return `${p.name}, ${country}${level}`;
}
