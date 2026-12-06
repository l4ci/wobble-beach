import { TICK_HZ } from './constants';

/** Ratings use rounded plain digits on every surface, independent of language. */
export const formatRating = (rating: number): string => String(Math.round(rating));

/** Elapsed seconds as m:ss; countdown callers round up before formatting. */
export function formatSeconds(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Elapsed simulation ticks as m:ss, following the configured tick rate. */
export const formatTicks = (ticks: number): string => formatSeconds(ticks / TICK_HZ);
