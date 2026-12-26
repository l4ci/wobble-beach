-- Ranked Turbo (#2926): a second Elo rating beside today's, which is Classic from now on. Additive: one new table and one column with
-- a default; no row of `ratings` changes, and the deletion journal is untouched. A server from before this file runs on the new
-- schema: it reads and writes `ratings` as before, and its steps get the default mode.
-- turbo_ratings has the columns of `ratings` (022): one row per account that finished a rated Turbo game; an account without a row
-- has no Turbo rating. Written only inside the transaction that settles a ranked Turbo ticket. Rows go with the account (FK cascade).
CREATE TABLE turbo_ratings (
 account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 rating integer NOT NULL,
 games integer NOT NULL CHECK (games >= 0),
 updated_at bigint NOT NULL
);
-- The mode of the ranked ticket a step belongs to: a duel keeps only the rank of its own mode active on the leaderboard.
ALTER TABLE rating_changes ADD COLUMN mode text NOT NULL DEFAULT 'classic' CHECK (mode IN ('classic','turbo'));
