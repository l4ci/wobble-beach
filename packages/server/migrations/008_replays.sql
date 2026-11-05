-- Replays deliberately stay outside account collections and their snapshots.
CREATE TABLE account_replays (
 id text NOT NULL,
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 created_at bigint NOT NULL,
 summary jsonb NOT NULL,
 body jsonb NOT NULL,
 PRIMARY KEY (account_id, id)
);
CREATE INDEX account_replay_order ON account_replays(account_id, created_at DESC, id COLLATE "C" DESC);
CREATE TABLE shared_replays (
 id text PRIMARY KEY,
 created_at bigint NOT NULL,
 expires_at bigint NOT NULL,
 body jsonb NOT NULL
);
CREATE INDEX shared_replay_expiry ON shared_replays(expires_at);
