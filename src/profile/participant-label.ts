import { countryCode, countryName, flagCode, type CountryCode } from '../data/countries';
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

/** Drawn mark in front of the text: the country's flag, the neutral flag, or the robot. Data only; `ui` and `render` draw it. */
export type ParticipantMark = { kind: 'flag'; code: CountryCode } | { kind: 'bot' };
/** Visible label: an optional drawn mark plus plain text. The text never carries game-supplied emoji. */
export interface ParticipantLabel { mark: ParticipantMark | null; text: string }

const flagOf = (p: { country: string | null }): CountryCode => flagCode(p.country === null ? 'XX' : countryCode(p.country, 'XX'));

/** The flag a human with this stored country shows; null (guest) and unknown countries show the neutral flag. */
export const countryMark = (country: string | null): ParticipantMark => ({ kind: 'flag', code: flagOf({ country }) });

/** The same label in two lines (the VS bar, #1441): mark + raw name, and the level or difficulty on its own, or null. */
export interface ParticipantLines { mark: ParticipantMark | null; name: string; detail: string | null }

export function participantLines(p: Participant, policy: LabelPolicy): ParticipantLines {
  if (p.kind === 'bot') return { mark: { kind: 'bot' }, name: p.name, detail: botDifficultyName(p.difficulty) };
  if (policy.showIdentity === false) return { mark: null, name: p.name, detail: null };
  const detail = policy.showLevel ? (p.level === null ? t('participant.level.unknown') : t('participant.level', { n: p.level })) : null;
  return { mark: { kind: 'flag', code: flagOf(p) }, name: p.name, detail };
}

/** Flag + `Name (Lv 4)` for a human, robot + `Name (Hard)` for a bot. Name spelling and case stay untouched. */
export function participantLabel(p: Participant, policy: LabelPolicy): ParticipantLabel {
  const { mark, name, detail } = participantLines(p, policy);
  if (p.kind === 'bot') return { mark, text: botLabel(name, botDifficultyName(p.difficulty)) };
  return { mark, text: detail === null ? name : `${name} (${detail})` };
}

/** Spoken equivalent of mark and text together; a drawn mark has no text of its own. */
export function accessibleParticipantLabel(p: Participant, policy: LabelPolicy): string {
  if (p.kind === 'bot') return accessibleBotLabel(p.name, botDifficultyName(p.difficulty));
  if (policy.showIdentity === false) return p.name;
  const known = p.country !== null && countryCode(p.country, 'XX') !== 'XX';
  const country = known ? t('participant.country.say', { country: countryName(countryCode(p.country, 'XX')) }) : t('participant.country.say.unknown');
  const level = !policy.showLevel ? '' : `, ${p.level === null ? t('participant.level.say.unknown') : t('participant.level.say', { n: p.level })}`;
  return `${p.name}, ${country}${level}`;
}
