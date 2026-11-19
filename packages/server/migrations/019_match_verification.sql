-- Match tickets and verified results (#1078, slice 2). Additive: two new tables, no change to any existing one.
-- Times are epoch milliseconds (bigint) like the other tables. A ticket is the server-side record of one match before it starts
-- (seed, rules, version, seats); a result row exists only for a match whose submitted input log re-simulated to the claimed end state.
-- Both tables go with the account: the account's own tickets and, through the explicit purge in the deletion store, the tickets
-- it was the opponent of (an opponent-linked log is evidence of that account too).
-- status 'void' closes a ticket without penalty (no digest, no reject reason): a deploy changed the canonical version while it
-- was open. profile_id / opponent_profile_id are checked at issue / join to name a live profile of that account's synced collection.
CREATE TABLE match_tickets (
 id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{1,64}$'),
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 profile_id text,
 opponent_account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,
 opponent_profile_id text,
 -- Each seat's claim at match start (loadout, quest period), stored as DECLARED: shape-checked, never verified or changed here.
 declared_loadout jsonb NOT NULL,
 declared_quest_period jsonb NOT NULL,
 opponent_declared_loadout jsonb,
 opponent_declared_quest_period jsonb,
 mode text NOT NULL CHECK (mode IN ('bot','2p','tournament','online')),
 rules jsonb NOT NULL,
 seed integer NOT NULL,
 initial_frame integer NOT NULL DEFAULT 0,
 version text NOT NULL,
 status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','settled','rejected','void')),
 digest0 bytea,
 digest1 bytea,
 pending jsonb,
 reason text,
 detail jsonb,
 issued_at bigint NOT NULL,
 expires_at bigint NOT NULL,
 closed_at bigint,
 CHECK (opponent_account_id IS NULL OR opponent_account_id <> account_id),
 CHECK (mode = 'online' OR opponent_account_id IS NULL),
 CHECK ((opponent_account_id IS NULL) = (opponent_declared_loadout IS NULL) AND (opponent_declared_loadout IS NULL) = (opponent_declared_quest_period IS NULL))
);
CREATE INDEX match_tickets_open ON match_tickets(account_id, status, expires_at);
CREATE INDEX match_tickets_opponent ON match_tickets(opponent_account_id) WHERE opponent_account_id IS NOT NULL;
CREATE TABLE match_results (
 ticket_id text PRIMARY KEY REFERENCES match_tickets(id) ON DELETE CASCADE,
 mode text NOT NULL,
 version text NOT NULL,
 winner smallint NOT NULL CHECK (winner IN (0,1)),
 result jsonb NOT NULL,
 ticks integer NOT NULL,
 checksum bigint NOT NULL,
 digest bytea NOT NULL,
 verified_at bigint NOT NULL
);
