-- Each seat's rating step per settled ranked ticket (#1424): the end screen shows the old and the new rating, and `ratings`
-- keeps only the current value. Additive: one new table; no existing table, row, column or constraint changes, and the
-- deletion journal is untouched. Written only inside the transaction that settles and rates the ticket (`rateSettled`), so a
-- settlement that rolls back leaves no row. One row per rated seat and ticket; a ticket that rated nobody (void, unranked,
-- held by the suspicious-pair rule) has none. games is the account's rated games after this ticket. Times are epoch
-- milliseconds (bigint). Rows go with the account (FK cascade).
-- ticket_id is no foreign key (as in ledger_entries): a ticket goes when either seat's account is deleted, the other seat's
-- step stays.
-- Personal data (#1424): an account's rating history per ticket, read only by the account itself; kept until it is deleted.
CREATE TABLE rating_changes (
 ticket_id text NOT NULL,
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 rating_before integer NOT NULL,
 rating_after integer NOT NULL,
 games integer NOT NULL CHECK (games >= 1),
 created_at bigint NOT NULL,
 PRIMARY KEY (account_id, ticket_id)
);
