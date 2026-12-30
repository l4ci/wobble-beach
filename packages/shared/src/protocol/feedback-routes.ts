import { isAdminFeedbackMessages, isAdminFeedbackRatings } from './admin-feedback';
import { isFeedbackMessage, isFeedbackReply, isFeedbackState } from './feedback';

/** The routes of feedback and bug reports (#3096), a table of their own: only late code needs them, and every guard in `ROUTES` is in the first load. */
export const FEEDBACK_ROUTES = {
  /** Whether the server takes feedback now (#3096). A server without it answers 404: it takes none. Public: not a cloud path. */
  feedback: { method: 'GET', path: '/feedback', res: isFeedbackState },
  /** A rating, a text or a bug report. `account: true` needs the login and CSRF token (401 without); `account: false` must carry neither login nor device key (400). Public: not a cloud path. */
  feedbackSend: { method: 'POST', path: '/feedback', req: isFeedbackMessage, res: isFeedbackReply },
  /** Feedback and bug reports (#3096): the ratings; the messages of one kind (`?kind=`, `?cursor=`), newest first; the replay of a bug report as it was sent, 404 without one. */
  adminFeedbackRatings: { method: 'GET', path: '/admin/feedback/ratings', res: isAdminFeedbackRatings },
  adminFeedbackMessages: { method: 'GET', path: '/admin/feedback/messages', res: isAdminFeedbackMessages },
  adminFeedbackReplay: { method: 'GET', path: '/admin/feedback/replays/:id' },
} as const;
