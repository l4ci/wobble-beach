-- Messages to a closed game (#3210). Additive: one new table, no change to an existing one.
-- One row per device subscription: the address of its push service and the two keys the browser made, the account and the
-- session that saved it, and the player's choices. `types` holds one boolean per switch; an absent switch has the default of
-- its type (PUSH_DEFAULTS in the shared protocol), so a later type needs no new column. Rows go with the account; sign-out of the device deletes them (src/routes/push.ts).
CREATE TABLE IF NOT EXISTS push_subscriptions (
 endpoint text PRIMARY KEY CHECK(char_length(endpoint) <= 1024),
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 session_hash text NOT NULL,
 p256dh text NOT NULL,
 auth text NOT NULL,
 enabled boolean NOT NULL DEFAULT true,
 types jsonb NOT NULL DEFAULT '{}',
 quiet boolean NOT NULL DEFAULT true,
 time_zone text NOT NULL,
 lang text NOT NULL,
 created_at bigint NOT NULL,
 used_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subscriptions_account ON push_subscriptions(account_id);
CREATE INDEX IF NOT EXISTS push_subscriptions_session ON push_subscriptions(session_hash);
