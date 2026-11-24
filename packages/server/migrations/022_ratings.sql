-- Elo ratings from verified ranked results (#1331). Additive: one new table, no change to any existing one.
-- Numbered 022 on purpose: the number was reserved for ratings on milestone/M02 (see 024), so the gap closes here.
-- One row per account that finished a rated game; an account without a row is unrated. rating is the stored integer Elo,
-- games the number of rated games it counts (the Elo step is bigger while games < 10). Times are epoch milliseconds (bigint).
-- Written only inside the transaction that settles a ranked ticket; the row goes with the account (FK cascade).
CREATE TABLE ratings (
 account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 rating integer NOT NULL,
 games integer NOT NULL CHECK (games >= 0),
 updated_at bigint NOT NULL
);
