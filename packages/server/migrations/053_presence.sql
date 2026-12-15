-- Presence (#2327). Additive: one column on board_entries.
--
-- board_entries.show_status: the 'Show my status to friends' switch, on by default. Off, the presence socket reports the account
-- as offline to every friend. The publish upsert never names it, like allow_requests (migration 052). The column goes with the
-- row, which goes with the account (FK cascade), so deletion needs no new purge.
ALTER TABLE board_entries ADD COLUMN IF NOT EXISTS show_status boolean NOT NULL DEFAULT true;
