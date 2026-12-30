import { isAdminAccountId, isAdminTimestamp } from './admin';
import { boardName } from './board';
import { FEEDBACK_RATINGS, isFeedbackId, isFeedbackRating, isFeedbackTech, isFeedbackText, type FeedbackKind, type FeedbackRating, type FeedbackTech } from './feedback';

/** The ratings of the game (#3096), for admins only. */
export interface AdminFeedbackRatings {
  asOf: string;
  /** False: the server takes no messages now; the old ones stay readable. */
  on: boolean;
  /** How many of each rating, from 1 to 5. */
  counts: number[];
  /** Weeks with a rating, oldest first, named by their Monday (UTC). `sum` over `count` is the average. */
  weeks: { week: string; count: number; sum: number }[];
}
/** One message with a text. Text of strangers. `sender` null: anonymous or without an account. */
export interface AdminFeedbackMessage {
  id: string;
  at: string;
  text: string;
  sender: { accountId: string; name: string | null } | null;
  rating: FeedbackRating | null;
  /** Only on a bug report. */
  tech?: FeedbackTech;
  /** Only on a bug report. `dropped`: one was sent, but the limits did not allow to keep it. */
  replay?: 'kept' | 'none' | 'dropped';
}
/** Newest first, `ADMIN_FEEDBACK_PAGE` at a time. */
export interface AdminFeedbackMessages { asOf: string; kind: FeedbackKind; messages: AdminFeedbackMessage[]; nextCursor: string | null }

export const ADMIN_FEEDBACK_PAGE = 50;
/** Time and id of the last shown message. */
export const FEEDBACK_CURSOR = /^(\d{1,15})_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

export const isAdminFeedbackRatings = (v: unknown): v is AdminFeedbackRatings => {
  const s = v as Partial<AdminFeedbackRatings> | null;
  return !!s && isAdminTimestamp(s.asOf) && typeof s.on === 'boolean' && Array.isArray(s.counts) && s.counts.length === FEEDBACK_RATINGS.length && s.counts.every(count)
    && Array.isArray(s.weeks) && s.weeks.length <= 60 && s.weeks.every(w => !!w && typeof w.week === 'string' && isAdminTimestamp(`${w.week}T00:00:00.000Z`) && count(w.count) && w.count > 0 && count(w.sum) && w.sum >= w.count && w.sum <= 5 * w.count);
};
export const isAdminFeedbackMessages = (v: unknown): v is AdminFeedbackMessages => {
  const s = v as Partial<AdminFeedbackMessages> | null;
  return !!s && isAdminTimestamp(s.asOf) && (s.kind === 'feedback' || s.kind === 'bug') && Array.isArray(s.messages) && s.messages.length <= ADMIN_FEEDBACK_PAGE
    && s.messages.every(m => !!m && isFeedbackId(m.id) && isAdminTimestamp(m.at) && isFeedbackText(m.text)
      && (m.sender === null || (!!m.sender && isAdminAccountId(m.sender.accountId) && (m.sender.name === null || boardName(m.sender.name) !== null)))
      && (s.kind === 'bug' ? m.rating === null && isFeedbackTech(m.tech) && ['kept', 'none', 'dropped'].includes(m.replay!) : m.rating === null || isFeedbackRating(m.rating)))
    && (s.nextCursor === null || (typeof s.nextCursor === 'string' && FEEDBACK_CURSOR.test(s.nextCursor)));
};
