-- Public board entry per account (#1342). Additive: one new table, no change to any existing one.
-- One row per account: the profile the account shows on the board (profile id, name, flag), whether the player chose it (chosen)
-- or it follows the active profile, and the server-owned `hidden` flag ("Hide me"). Times are epoch milliseconds (bigint).
-- A row may hold only `hidden` (toggled before the first publish): profile_id, name and country are then all null, never partly set.
-- The publish upsert never names `hidden`, so a publish from any device leaves it as it was. The row goes with the account (FK cascade).
CREATE TABLE board_entries (
 account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 profile_id text CONSTRAINT board_entries_profile_id_format CHECK (profile_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 name text CONSTRAINT board_entries_name_length CHECK (char_length(name) BETWEEN 1 AND 18),
 country text CONSTRAINT board_entries_country_format CHECK (country ~ '^[A-Z]{2}$'),
 chosen boolean NOT NULL DEFAULT false,
 hidden boolean NOT NULL DEFAULT false,
 updated_at bigint NOT NULL,
 CONSTRAINT board_entries_published_together CHECK ((profile_id IS NULL) = (name IS NULL) AND (name IS NULL) = (country IS NULL))
);
