-- Public profile (#2325 T2): the look the client publishes with its board entry (head shape, parts, colour, ball), as the route
-- stored it after dropping the items the profile does not own. Additive and nullable: no rewrite, no backfill; an entry
-- published before this or by an older client has none. The row goes with the account (FK cascade), so deletion needs no new purge.
ALTER TABLE board_entries ADD COLUMN look jsonb;
