import type { FeedbackRating } from '@wobble/shared/protocol';

/** Fill and mouth of each face, from 1 (bad) to 5 (great). The only place with these colours. */
const FACES: Record<FeedbackRating, { fill: string; mouth: string }> = {
  1: { fill: '#e8604c', mouth: 'M20 35q10-9 20 0' },
  2: { fill: '#f39a3d', mouth: 'M21 34q9-5 18 0' },
  3: { fill: '#ffd21f', mouth: 'M21 33h18' },
  4: { fill: '#9ad14b', mouth: 'M21 31q9 7 18 0' },
  5: { fill: '#35c780', mouth: 'M19 29q11 15 22 0z' },
};

export const ratingFill = (rating: FeedbackRating): string => FACES[rating].fill;

/** The face of a rating as static SVG markup; its name stands next to it as text. */
export const ratingFace = (rating: FeedbackRating): string => {
  const { fill, mouth } = FACES[rating];
  return `<svg class="ratingface" viewBox="0 0 60 52" aria-hidden="true" stroke="var(--ink)" stroke-linecap="round" stroke-linejoin="round">`
    + `<path d="M4 48a26 40 0 0 1 52 0z" fill="${fill}" stroke-width="4"/>`
    + `<g fill="var(--ink)" stroke="none"><circle cx="22" cy="23" r="3.5"/><circle cx="38" cy="23" r="3.5"/></g>`
    + `<path d="${mouth}" fill="${rating === 5 ? 'var(--ink)' : 'none'}" stroke-width="3.5"/></svg>`;
};

/** A face with its word as a button. */
export const ratingButton = (rating: FeedbackRating, id: string): string =>
  `<button type="button" class="fb-face" id="${id}">${ratingFace(rating)}<span data-i18n="feedback.rate.${rating}"></span></button>`;
