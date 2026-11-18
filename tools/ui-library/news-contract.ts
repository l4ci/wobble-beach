import { NEWS, newestFirst, unreadCount } from '../../src/data/news';

/** The posts by age. `newestFirst` in `src/data/news.ts` is the one rule for which post is newest; nothing else orders them. */
const BY_AGE = newestFirst(NEWS);
export const NEWEST_NEWS = BY_AGE[0];
export const OLDEST_NEWS = BY_AGE[BY_AGE.length - 1];
/** A post with both an older and a newer neighbour. */
export const MIDDLE_NEWS = BY_AGE[Math.floor(BY_AGE.length / 2)];

/** Day after the newest post: the unread window (7 days) is measured from here, not from the real clock, so the badge never ages out of the catalog. */
export const NEWS_CLOCK = Date.parse(`${NEWEST_NEWS.date}T12:00:00Z`) + 86_400_000;

/** Guest badge count of the `home-news` case at `NEWS_CLOCK`. Derived, so a new post needs no edit here, in the case or in t3.spec. */
export const HOME_NEWS_UNREAD = String(unreadCount(NEWS, [], NEWS_CLOCK));

/** Id of the newest post, the one the `home-news` case checks. */
export const NEWEST_NEWS_ID = NEWEST_NEWS.id;
