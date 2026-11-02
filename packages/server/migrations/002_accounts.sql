-- Additive: existing device saves remain byte-for-byte unchanged until explicit adoption.
CREATE TABLE accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE,
 is_admin boolean NOT NULL DEFAULT false, auth_epoch bigint NOT NULL DEFAULT 0
);
ALTER TABLE devices ADD CONSTRAINT devices_account_fk FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;
CREATE TABLE account_login_grants (
 token_hash text PRIMARY KEY, email text NOT NULL, account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,
 expires_at bigint NOT NULL
);
CREATE INDEX account_login_expiry ON account_login_grants(expires_at);
CREATE TABLE account_sessions (
 token_hash text PRIMARY KEY, account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 csrf_hash text NOT NULL, idle_at bigint NOT NULL, absolute_at bigint NOT NULL
);
CREATE INDEX account_session_expiry ON account_sessions(idle_at);
-- Reserved ownership/revision structures for T2. No login writes to these tables.
CREATE TABLE account_collections (
 account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 revision bigint NOT NULL DEFAULT 0, body text NOT NULL
);
CREATE TABLE account_snapshots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 name text NOT NULL, body text NOT NULL, revision bigint NOT NULL
);
-- Detached denial state deliberately has no account/email/save foreign key (T3).
CREATE TABLE revoked_device_tokens (token_hash text PRIMARY KEY);
