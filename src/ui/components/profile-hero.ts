import { esc } from '../dom';
import { beachPicture } from './beach-picture';
import { flagOf } from './slot';

export interface ProfileHero {
  /** Without a name (a profile that is loading or not there) the picture has only `below`. */
  name?: string;
  country?: string;
  /** The labels under the name, from `heroTag`. */
  tags?: readonly string[];
  /** Markup under the labels. */
  below?: string;
  /** Whether a wobble stands on the sand; `paintBeachPictures` gets its look. */
  figure: boolean;
  /** `band` is the wide beach without palms, for a picture too flat to show them. */
  frame?: 'wide' | 'band';
  /** Extra class of the picture. */
  className?: string;
}

/** A label on the picture; `html` is escaped by the caller. */
export const heroTag = (html: string, { className = '', title = '' } = {}): string =>
  `<span class="me-tag${className && ` ${className}`}"${title && ` title="${esc(title)}"`}>${html}</span>`;

/** The beach at the top of a player's page (#3076, #3138): the wobble on the sand, name and flag, labels. My profile and the profile of another player share it. */
export function profileHero({ name, country, tags = [], below = '', figure, frame = 'wide', className }: ProfileHero): string {
  const title = name === undefined ? '' : `<h2 class="me-name">${esc(name)}${country === undefined ? '' : ` ${flagOf(country)}`}</h2>`;
  return beachPicture({ frame, sky: 'online', figures: figure ? 1 : 0, className: `me-hero${className ? ` ${className}` : ''}`,
    content: `<div class="me-who">${title}${tags.length ? `<div class="me-tags">${tags.join('')}</div>` : ''}${below}</div>` });
}
