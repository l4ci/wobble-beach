-- Shadow economy ledger (#1341 slice 1, #1343). Additive: two new tables and one trigger, no change to any existing table.
-- Numbered 024: 021-023 are taken on milestone/M02 (ranked flag, ratings, board entries), so the numbers do not collide when
-- M02 lands on main. Times are epoch milliseconds (bigint) like the other tables.
-- Every ticket the server settles as verified books its awards per (account, profile) in the ticket's own transaction, with the
-- client's settlement rules under the ticket's pinned economy version. Shadow: nothing reads it yet; the client stays authoritative.
-- ledger_entries is append-only (an UPDATE raises); rows leave only with their account (explicit purge and ON DELETE CASCADE).
-- ticket_id is no foreign key: a ticket goes when either seat's account is deleted, the other seat's bookings stay.
CREATE TABLE ledger_entries (
 id bigserial PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 profile_id text NOT NULL,
 ticket_id text NOT NULL,
 source text NOT NULL CHECK (source IN ('match','afk','departure','streak','level')),
 gold bigint NOT NULL,
 xp bigint NOT NULL,
 economy_version integer NOT NULL,
 booked_at bigint NOT NULL,
 UNIQUE (ticket_id, account_id, profile_id, source)
);
CREATE INDEX ledger_entries_account ON ledger_entries(account_id, profile_id, id);
CREATE FUNCTION ledger_entries_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only';
END;
$$;
CREATE TRIGGER ledger_entries_no_update BEFORE UPDATE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION ledger_entries_append_only();
-- The economy fields a settlement reads and writes, derived from the entries; one row per (account, profile).
CREATE TABLE ledger_balances (
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 profile_id text NOT NULL,
 gold bigint NOT NULL,
 xp bigint NOT NULL,
 gold_earned bigint NOT NULL,
 reward_streak bigint NOT NULL,
 reward_level integer NOT NULL,
 updated_at bigint NOT NULL,
 PRIMARY KEY (account_id, profile_id)
);
