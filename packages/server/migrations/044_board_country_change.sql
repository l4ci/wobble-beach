-- The time of the account's last accepted board country change after its first ranked duel (#1699, ruling 6): from then
-- on the country changes at most once in 30 days (BOARD_COUNTRY_CHANGE_DAYS). Epoch milliseconds (bigint), as `updated_at`.
-- Null: no change since the first ranked duel; changes before it are free and stamp nothing.
-- Additive: one nullable column, no default, no backfill; no other table, row or constraint changes, and the deletion
-- journal is untouched. The column goes with the row (FK cascade on the account). A reverted build ignores it.
-- Personal data: part of the account's own board entry, read only by the account itself; kept until the account is deleted.
ALTER TABLE board_entries ADD COLUMN country_changed_at bigint;
