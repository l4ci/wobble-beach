-- Each seat's rating step per settled ranked ticket (#1424): the end screen shows the old and the new rating, and `ratings`
-- keeps only the current value. Additive: one new table; no existing table, row, column or constraint changes, and the
-- deletion journal is untouched. Written only inside the transaction that settles the ticket, so a settlement that rolls back
-- leaves no row. One row per seat and settled ranked ticket: a rated ticket stores the rating before and after it and the
-- account's rated games after it; a ticket whose result changed no rating (held by the suspicious-pair rule, #1339) stores the
-- row with all three null, and nothing says why. Void and unranked tickets, and tickets settled before this table, have no row.
-- Times are epoch milliseconds (bigint). Rows go with the account (FK cascade).
-- ticket_id is no foreign key (as in ledger_entries): a ticket goes when either seat's account is deleted, the other seat's
-- step stays.
-- Personal data (#1424): an account's rating history per ranked match, read only by the account itself; kept until the account
-- is deleted.
CREATE TABLE rating_changes (
 ticket_id text NOT NULL,
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 rating_before integer,
 rating_after integer,
 games integer CHECK (games >= 1),
 created_at bigint NOT NULL,
 PRIMARY KEY (account_id, ticket_id),
 CHECK ((rating_before IS NULL) = (rating_after IS NULL) AND (rating_after IS NULL) = (games IS NULL))
);
