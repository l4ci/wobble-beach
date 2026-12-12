-- Public profile (#2325 T1): every board entry gets a random public id, its public address `#/p/<public_id>`. Additive: one new
-- column, filled for every existing row by the volatile default (one draw per row) and for every new row on insert.
-- 16 random bytes of gen_random_uuid() (122 random bits) in base64url without padding: 22 characters, never derived from the
-- account or profile id. The id goes with the row, which goes with the account (FK cascade), so deletion needs no new purge.
ALTER TABLE board_entries ADD COLUMN public_id text NOT NULL
  DEFAULT translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=', '-_')
  CONSTRAINT board_entries_public_id_format CHECK (public_id ~ '^[A-Za-z0-9_-]{22}$');
ALTER TABLE board_entries ADD CONSTRAINT board_entries_public_id_unique UNIQUE (public_id);
