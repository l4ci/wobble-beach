-- Votes on the moves of the running playtest (#2982). Additive: one new table, no change to an existing one.
-- `id` is a random number the game makes for the votes alone. No account, device key, name or address, and no link to a match.
-- Rows are deleted 90 days after their last change by the hourly purge (src/playtest-store.ts).
CREATE TABLE playtest_votes (
 id uuid PRIMARY KEY,
 device text NOT NULL CHECK(device IN ('keyboard','touch','gamepad')),
 mode text NOT NULL CHECK(mode IN ('bot','online')),
 crouch text CHECK(crouch IN ('up','down')),
 spike text CHECK(spike IN ('up','down')),
 dive text CHECK(dive IN ('up','down')),
 comment text NOT NULL DEFAULT '' CHECK(char_length(comment) <= 300),
 at timestamptz NOT NULL
);
CREATE INDEX playtest_votes_at ON playtest_votes(at);
