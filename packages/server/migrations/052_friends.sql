-- Friends (#2326). Additive: two columns on board_entries and two new tables.
--
-- board_entries.visibility: who sees the profile, `public`, `friends` or `private`; backfilled from `hidden` (true is private).
-- The store writes `hidden` with it on every visibility write (hidden = visibility <> 'public'), so every reader that filters
-- `NOT hidden` (leaderboard, referral names) keeps a Friends profile off the board like a private one, and clients from before
-- #2325 T3 keep reading `hidden`. board_entries.allow_requests: the 'Allow friend requests' switch, on by default.
ALTER TABLE board_entries ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public'
  CONSTRAINT board_entries_visibility_value CHECK (visibility IN ('public','friends','private'));
UPDATE board_entries SET visibility = 'private' WHERE hidden AND visibility = 'public';
ALTER TABLE board_entries ADD COLUMN IF NOT EXISTS allow_requests boolean NOT NULL DEFAULT true;

-- friendships: one row per pair, the lower account id first (no direction once accepted). Times are epoch milliseconds (bigint).
-- Both sides cascade with their account.
CREATE TABLE IF NOT EXISTS friendships (
 account_lo uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 account_hi uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 created_at bigint NOT NULL,
 PRIMARY KEY (account_lo, account_hi),
 CONSTRAINT friendships_ordered CHECK (account_lo < account_hi)
);
CREATE INDEX IF NOT EXISTS friendships_hi ON friendships(account_hi);

-- friend_requests: one row per (sender, receiver). `open` until answered: an accepted or withdrawn request is deleted; a declined
-- one stays with answered_at for the 30-day cooldown (FRIEND_DECLINE_COOLDOWN_MS) and a later request after it replaces the row.
CREATE TABLE IF NOT EXISTS friend_requests (
 sender_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 receiver_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 state text NOT NULL CONSTRAINT friend_requests_state_value CHECK (state IN ('open','declined')),
 created_at bigint NOT NULL,
 answered_at bigint,
 PRIMARY KEY (sender_account_id, receiver_account_id),
 CONSTRAINT friend_requests_not_self CHECK (sender_account_id <> receiver_account_id),
 CONSTRAINT friend_requests_answered CHECK ((state = 'declined') = (answered_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS friend_requests_receiver ON friend_requests(receiver_account_id);
