-- Online endings per account and per pair of accounts (#1339, design note 2026-11-15, 9.10 rule 25). Additive: two new tables;
-- no existing table, row, column or constraint changes, and the deletion journal is untouched.
-- Counters only, one row per account and one per pair (the lower account id first), never one row per ticket, so the size is
-- bounded by accounts and pairs. Each closing of an online ticket with two seats adds 1 to `endings` and, when it is suspect,
-- 1 to its kind: diverged, interrupted, unconfirmed (voids), one_receipt and departure (wins). Written only inside the
-- transaction that closes the ticket. Times are epoch milliseconds (bigint). Rows go with either account (FK cascade).
CREATE TABLE account_endings (
 account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 endings integer NOT NULL CHECK (endings >= 0),
 diverged integer NOT NULL CHECK (diverged >= 0),
 interrupted integer NOT NULL CHECK (interrupted >= 0),
 unconfirmed integer NOT NULL CHECK (unconfirmed >= 0),
 one_receipt integer NOT NULL CHECK (one_receipt >= 0),
 departure integer NOT NULL CHECK (departure >= 0),
 updated_at bigint NOT NULL,
 CHECK (diverged + interrupted + unconfirmed + one_receipt + departure <= endings)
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
 updated_at bigint NOT NULL,
 PRIMARY KEY (account_lo, account_hi),
 CHECK (account_lo < account_hi),
 CHECK (diverged + interrupted + unconfirmed + one_receipt + departure <= endings)
);
-- The cascade from the higher account's deletion finds its rows without a scan.
CREATE INDEX pair_endings_hi ON pair_endings(account_hi);
