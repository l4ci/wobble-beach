ALTER TABLE account_login_grants ADD COLUMN auth_epoch bigint;
UPDATE account_login_grants g SET auth_epoch=a.auth_epoch FROM accounts a WHERE g.account_id=a.id;
CREATE TABLE account_deletion_grants (
 token_hash text PRIMARY KEY, account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 session_hash text NOT NULL REFERENCES account_sessions(token_hash) ON DELETE CASCADE,
 auth_epoch bigint NOT NULL, expires_at bigint NOT NULL
);
-- A committed authorization fence survives a later journal/DB failure. No email or save payload.
-- It has no FK: a partially completed purge must not silently remove its recovery intent.
CREATE TABLE pending_account_deletions (
 account_id uuid PRIMARY KEY, device_hashes text[] NOT NULL
);
