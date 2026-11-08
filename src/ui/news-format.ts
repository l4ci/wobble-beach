import type { Lang } from '../i18n';

/** `YYYY-MM-DD` (UTC day of a post) in the reader's language, e.g. "8. Nov. 2026". */
export function newsDate(date: string, lang: Lang): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(lang, { dateStyle: 'medium', timeZone: 'UTC' });
}
