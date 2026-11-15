import { NEWS, unreadCount } from '../../src/data/news';

/** Day after the newest post: the unread window (7 days) is measured from here, not from the real clock, so the badge never ages out of the catalog. */
export const NEWS_CLOCK = Date.parse(`${NEWS[NEWS.length - 1].date}T12:00:00Z`) + 86_400_000;

/** Guest badge count of the `home-news` case at `NEWS_CLOCK`. Derived, so a new post needs no edit here, in the case or in t3.spec. */
export const HOME_NEWS_UNREAD = String(unreadCount(NEWS, [], NEWS_CLOCK));

/** Id of the newest post, the one the `home-news` case checks. Derived from `NEWS`, so a new post needs no edit in the case. */
export const NEWEST_NEWS_ID = NEWS[NEWS.length - 1].id;
