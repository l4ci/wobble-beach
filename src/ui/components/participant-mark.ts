import type { CountryCode } from '../../data/countries';
import type { ParticipantLabel, ParticipantMark } from '../../profile/participant-label';
import { registry as flags } from '../../render/icons/flag-registry';
import { registry as marks } from '../../render/icons/mark-registry';
import { esc } from '../dom';
import { icon } from './icon';

/**
 * A drawn flag in running text. Each flag is its own `<img>` document, so the upstream SVG ids
 * (`flag-icons-de`, `kr-a`…) never collide when one page shows the same country twice.
 * `label` names the country when the flag carries meaning on its own; without it the flag is decoration
 * and the surrounding text or `aria-label` says the country.
 */
export function flagIcon(code: CountryCode, label?: string): string {
  return `<span class="inline-icon flag-icon" data-icon="flag:${code}">${icon(`flag:${code}`, flags, { label })}</span>`;
}

/** The profile marker in front of a player's name; decoration, the name says who it is. */
export const personIcon = (): string => `<span class="inline-icon" data-icon="mark:person">${icon('mark:person', marks)}</span>`;

/** The random-name dice inside its chip; decoration, the chip's aria-label names the action. */
export const diceIcon = (): string => `<span class="inline-icon" data-icon="mark:dice" aria-hidden="true">${icon('mark:dice', marks)}</span>`;

/** Mark of a participant label, always decorative: callers put the spoken label on the element around it. */
export function participantMarkHtml(mark: ParticipantMark | null): string {
  if (!mark) return '';
  if (mark.kind === 'flag') return flagIcon(mark.code);
  return `<span class="inline-icon" data-icon="achievement:robot">${icon('achievement:robot', marks)}</span>`;
}

/** Mark plus escaped text, as one inline run. */
export function participantLabelHtml(label: ParticipantLabel): string {
  const mark = participantMarkHtml(label.mark);
  return mark ? `${mark} ${esc(label.text)}` : esc(label.text);
}
