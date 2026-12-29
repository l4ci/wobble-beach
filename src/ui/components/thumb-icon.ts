import { esc } from '../dom';
/** A thumb up; CSS turns it round for a thumb down (#2982). */
export const THUMB = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 21V10l4.5-7.5c2 0 2.8 1.6 2.3 3.6L14 9.5h5.2c1.3 0 2.2 1.2 1.9 2.4l-1.8 7.2c-.3 1.1-1.2 1.9-2.4 1.9zM3 10h3v11H3z"/></svg>';
/** A thumb with its text, as the admin page shows votes. */
export const voteThumb = (vote: 'up' | 'down', text: string): string => `<span class="ap-thumb ${vote}">${THUMB}${esc(text)}</span>`;
