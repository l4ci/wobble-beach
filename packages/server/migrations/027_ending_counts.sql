-- Online endings per account and per pair of accounts (#1339, design note 2026-11-15, 9.10 rule 25). Additive: two new tables;
-- no existing table, row, column or constraint changes, and the deletion journal is untouched.
-- Counters only, one row per account and one per pair (the lower account id first), never one row per ticket, so the size is
-- bounded by accounts and pairs. Each counted closing of an online ticket with two seats (a settlement, or a suspect void) adds
-- 1 to `endings` and, when it is suspect, 1 to its kind: diverged, interrupted, unconfirmed (voids, blamed on nobody),
-- one_receipt and departure (wins). A settled ranked ticket adds 1 to `ranked_results`. A suspect ranked result counts against
-- one account only: a one-receipt win against the seat that sent no finished log, a departure against the seat that left
-- (maintainer decision on #1339, 2026-11-22): `ranked_suspect` of that account's row and `suspect_lo` or `suspect_hi` of the pair's. The suspicious-pair rule
-- weighs an account's suspect count against the pair's ranked results. Written only inside the transaction that closes the
-- ticket. Times are epoch milliseconds (bigint). Rows go with either account (FK cascade).
-- Personal data (#1403): which two accounts played each other, how often and how their games ended; it feeds an automated
-- rating hold and is kept until either account is deleted.
CREATE TABLE account_endings (
 account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 endings integer NOT NULL CHECK (endings >= 0),
 diverged integer NOT NULL CHECK (diverged >= 0),
 interrupted integer NOT NULL CHECK (interrupted >= 0),
 unconfirmed integer NOT NULL CHECK (unconfirmed >= 0),
 one_receipt integer NOT NULL CHECK (one_receipt >= 0),
 departure integer NOT NULL CHECK (departure >= 0),
 ranked_results integer NOT NULL CHECK (ranked_results >= 0),
 ranked_suspect integer NOT NULL CHECK (ranked_suspect >= 0),
 updated_at bigint NOT NULL,
 CHECK (diverged + interrupted + unconfirmed + one_receipt + departure <= endings),
 CHECK (ranked_results <= endings AND ranked_suspect <= ranked_results AND ranked_suspect <= one_receipt + departure)
);
CREATE TABLE pair_endings (
 account_lo uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 account_hi uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 endings integer NOT NULL CHECK (endings >= 0),
 diverged integer NOT NULL CHECK (diverged >= 0),
 interrupted integer NOT NULL CHECK (interrupted >= 0),
 unconfirmed integer NOT NULL CHECK (unconfirmed >= 0),
 one_receipt integer NOT NULL CHECK (one_receipt >= 0),
 departure integer NOT NULL CHECK (departure >= 0),
 ranked_results integer NOT NULL CHECK (ranked_results >= 0),
 suspect_lo integer NOT NULL CHECK (suspect_lo >= 0),
 suspect_hi integer NOT NULL CHECK (suspect_hi >= 0),
 updated_at bigint NOT NULL,
 PRIMARY KEY (account_lo, account_hi),
 CHECK (account_lo < account_hi),
 CHECK (diverged + interrupted + unconfirmed + one_receipt + departure <= endings),
 CHECK (ranked_results <= endings AND suspect_lo + suspect_hi <= ranked_results AND suspect_lo + suspect_hi <= one_receipt + departure)
);
-- The cascade from the higher account's deletion finds its rows without a scan.
CREATE INDEX pair_endings_hi ON pair_endings(account_hi);
