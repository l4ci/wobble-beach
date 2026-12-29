-- Numbers of the playtest moves that an admin sets (#3065). Additive: three new tables, no change to an existing one.
-- A set never changes and is never deleted: finished matches carry its numbers, and votes name it. Going back to an old set adds a line to the log.
CREATE TABLE playtest_sets (
 set_no integer PRIMARY KEY CHECK(set_no > 0),
 numbers jsonb NOT NULL UNIQUE,
 created_at timestamptz NOT NULL
);
-- Which set became active, when, and by whom; the newest line is the active one. The account goes empty when it is deleted.
CREATE TABLE playtest_set_log (
 id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
 set_no integer NOT NULL REFERENCES playtest_sets(set_no),
 account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
 at timestamptz NOT NULL
);
CREATE INDEX playtest_set_log_account ON playtest_set_log(account_id);
-- Votes on a set: one per device number and set. `playtest_votes` keeps the votes on version 1 of the moves (0.38.0), from before the sets.
-- An API of 0.38.0 that still runs during a deployment knows only that table, and its games play only version 1, so what it writes is right.
CREATE TABLE playtest_set_votes (
 id uuid NOT NULL,
 set_no integer NOT NULL REFERENCES playtest_sets(set_no),
 device text NOT NULL CHECK(device IN ('keyboard','touch','gamepad')),
 mode text NOT NULL CHECK(mode IN ('bot','online')),
 crouch text CHECK(crouch IN ('up','down')),
 spike text CHECK(spike IN ('up','down')),
 dive text CHECK(dive IN ('up','down')),
 comment text NOT NULL DEFAULT '' CHECK(char_length(comment) <= 300),
 at timestamptz NOT NULL,
 PRIMARY KEY(id, set_no)
);
CREATE INDEX playtest_set_votes_at ON playtest_set_votes(at);
